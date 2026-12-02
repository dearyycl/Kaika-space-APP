<?php

namespace App\Services;

/**
 * Laporan Produk (khusus Owner) — fungsi murni: array masuk, array keluar. Mudah diuji tanpa database.
 *
 * Konteks ($ctx):
 *   orders      : pesanan LUNAS pada rentang. [ ['items'=>[ ['menu_id','menu_name','quantity','unit_price','unit_cost','menu_cost',
 *                 'category','brand','options'=>[ ['name','type','price','qty'] ]] ]] ]
 *   catalog     : semua menu [ ['id','name','category','brand','price','is_available'] ]
 *   ingredients : [ ['id','name','uom','stock','min_stock'] ]
 *   movements   : buku stok [ ['ingredient_id','ingredient','uom','type'=>in|out,'qty','source','note','occurred_at'=>'Y-m-d H:i'] ]
 *   usages      : pemakaian manual kasir [ ['used_at','item_name','qty','uom','user_name','note'] ]
 *   from,to,as_of : 'Y-m-d' (as_of dipakai "Qty stok berdasarkan tanggal")
 *   q           : kata kunci pencarian (opsional)
 *
 * Hasil: ['type','title','columns'=>[['key','label','kind'=>text|int|money|pct|qty]],'rows'=>[...],'note'=>?string]
 */
class ProductReportBuilder
{
    public const TYPES = [
        'sku' => 'Penjualan berdasarkan SKU',
        'category' => 'Penjualan berdasarkan Kategori',
        'addon' => 'Penjualan Add-On Per Item',
        'package' => 'Penjualan Paket',
        'qty_sold' => 'Qty Produk Terjual',
        'unsold' => 'Produk Tidak Laku',
        'stock_remaining' => 'Sisa Stok Produk',
        'stock_uom' => 'Sisa stok berdasarkan satuan (UOM)',
        'stock_by_date' => 'Qty stok berdasarkan tanggal',
        'stock_in' => 'Stok Masuk',
        'stock_out' => 'Stok Keluar',
        'product_out' => 'Qty Produk Keluar',
        'stock_alert' => 'Peringatan Sisa Stok',
        'manual_usage' => 'Pemakaian Bahan Manual (Kasir)',
    ];

    public static function build(string $type, array $ctx): array
    {
        if (! isset(self::TYPES[$type])) {
            throw new \InvalidArgumentException("Jenis laporan tidak dikenal: $type");
        }

        $result = self::{'r_' . $type}($ctx);
        $result = array_merge(['type' => $type, 'title' => self::TYPES[$type], 'note' => null], $result);

        $q = mb_strtolower(trim((string) ($ctx['q'] ?? '')));
        if ($q !== '') {
            $result['rows'] = array_values(array_filter($result['rows'], function ($row) use ($q) {
                foreach ($row as $v) {
                    if (is_string($v) && str_contains(mb_strtolower($v), $q)) {
                        return true;
                    }
                }

                return false;
            }));
        }

        return $result;
    }

    private static function col(string $key, string $label, string $kind = 'text'): array
    {
        return ['key' => $key, 'label' => $label, 'kind' => $kind];
    }

    private static function unitCost(array $i): int
    {
        return (int) ($i['unit_cost'] ?? 0) > 0 ? (int) $i['unit_cost'] : (int) ($i['menu_cost'] ?? 0);
    }

    /** Agregasi penjualan per menu. */
    private static function perMenu(array $ctx): array
    {
        $m = [];
        foreach ($ctx['orders'] ?? [] as $o) {
            foreach ($o['items'] as $i) {
                $k = ($i['menu_id'] ?? null) !== null ? 'id:' . $i['menu_id'] : 'name:' . $i['menu_name'];
                $m[$k] ??= ['name' => $i['menu_name'], 'category' => $i['category'] ?? 'Lainnya', 'brand' => $i['brand'] ?? 'Lainnya', 'qty' => 0, 'revenue' => 0, 'cogs' => 0, 'menu_id' => $i['menu_id'] ?? null];
                $q = (int) $i['quantity'];
                $m[$k]['qty'] += $q;
                $m[$k]['revenue'] += $q * (int) $i['unit_price'];
                $m[$k]['cogs'] += $q * self::unitCost($i);
            }
        }

        return $m;
    }

    private static function pct(float|int $part, float|int $whole): float
    {
        return $whole > 0 ? round($part * 100 / $whole, 1) : 0.0;
    }

    private static function r_sku(array $ctx): array
    {
        $rows = array_values(self::perMenu($ctx));
        usort($rows, fn ($a, $b) => $b['qty'] <=> $a['qty'] ?: strcmp($a['name'], $b['name']));

        return [
            'columns' => [self::col('name', 'Produk'), self::col('category', 'Grup'), self::col('brand', 'Brand'), self::col('qty', 'Qty Terjual', 'int'), self::col('revenue', 'Total Penjualan', 'money'), self::col('profit', 'Laba', 'money')],
            'rows' => array_map(fn ($r) => ['name' => $r['name'], 'category' => $r['category'], 'brand' => $r['brand'], 'qty' => $r['qty'], 'revenue' => $r['revenue'], 'profit' => $r['revenue'] - $r['cogs']], $rows),
        ];
    }

    private static function r_category(array $ctx): array
    {
        $g = [];
        foreach (self::perMenu($ctx) as $r) {
            $g[$r['category']] ??= ['category' => $r['category'], 'brand' => $r['brand'], 'qty' => 0, 'revenue' => 0, 'cogs' => 0];
            $g[$r['category']]['qty'] += $r['qty'];
            $g[$r['category']]['revenue'] += $r['revenue'];
            $g[$r['category']]['cogs'] += $r['cogs'];
        }
        $rows = array_values($g);
        usort($rows, fn ($a, $b) => $b['revenue'] <=> $a['revenue'] ?: strcmp($a['category'], $b['category']));
        $total = array_sum(array_column($rows, 'revenue'));

        return [
            'columns' => [self::col('category', 'Kategori'), self::col('brand', 'Brand'), self::col('qty', 'Qty Terjual', 'int'), self::col('revenue', 'Total Penjualan', 'money'), self::col('profit', 'Laba', 'money'), self::col('share', 'Porsi', 'pct')],
            'rows' => array_map(fn ($r) => ['category' => $r['category'], 'brand' => $r['brand'], 'qty' => $r['qty'], 'revenue' => $r['revenue'], 'profit' => $r['revenue'] - $r['cogs'], 'share' => self::pct($r['revenue'], $total)], $rows),
        ];
    }

    private static function r_addon(array $ctx): array
    {
        $a = [];
        foreach ($ctx['orders'] ?? [] as $o) {
            foreach ($o['items'] as $i) {
                foreach ($i['options'] ?? [] as $opt) {
                    if (($opt['type'] ?? '') !== 'topping') {
                        continue;
                    }
                    $key = $opt['name'];
                    $q = (int) ($opt['qty'] ?? 1) * (int) $i['quantity'];
                    $a[$key] ??= ['name' => $opt['name'], 'qty' => 0, 'revenue' => 0, 'items' => []];
                    $a[$key]['qty'] += $q;
                    $a[$key]['revenue'] += $q * (int) ($opt['price'] ?? 0);
                    $a[$key]['items'][$i['menu_name']] = true;
                }
            }
        }
        $rows = array_values($a);
        usort($rows, fn ($x, $y) => $y['qty'] <=> $x['qty'] ?: strcmp($x['name'], $y['name']));

        return [
            'columns' => [self::col('name', 'Add-On'), self::col('menus', 'Dipakai di (menu)', 'int'), self::col('qty', 'Qty Terjual', 'int'), self::col('revenue', 'Total Penjualan', 'money')],
            'rows' => array_map(fn ($r) => ['name' => $r['name'], 'menus' => count($r['items']), 'qty' => $r['qty'], 'revenue' => $r['revenue']], $rows),
        ];
    }

    private static function r_package(array $ctx): array
    {
        return [
            'columns' => [self::col('name', 'Paket'), self::col('qty', 'Qty Terjual', 'int'), self::col('revenue', 'Total Penjualan', 'money')],
            'rows' => [],
            'note' => 'Aplikasi belum memiliki produk bertipe paket. Laporan ini akan terisi setelah fitur paket ditambahkan.',
        ];
    }

    private static function r_qty_sold(array $ctx): array
    {
        $rows = array_values(self::perMenu($ctx));
        usort($rows, fn ($a, $b) => $b['qty'] <=> $a['qty'] ?: strcmp($a['name'], $b['name']));
        $total = array_sum(array_column($rows, 'qty'));

        return [
            'columns' => [self::col('name', 'Produk'), self::col('category', 'Kategori'), self::col('qty', 'Qty Terjual', 'int'), self::col('share', 'Porsi', 'pct')],
            'rows' => array_map(fn ($r) => ['name' => $r['name'], 'category' => $r['category'], 'qty' => $r['qty'], 'share' => self::pct($r['qty'], $total)], $rows),
        ];
    }

    private static function r_unsold(array $ctx): array
    {
        $sold = [];
        foreach (self::perMenu($ctx) as $r) {
            if ($r['menu_id'] !== null) {
                $sold[$r['menu_id']] = true;
            }
        }
        $rows = [];
        foreach ($ctx['catalog'] ?? [] as $m) {
            if (! isset($sold[$m['id']])) {
                $rows[] = ['name' => $m['name'], 'category' => $m['category'] ?? '', 'brand' => $m['brand'] ?? '', 'price' => (int) $m['price'], 'status' => ($m['is_available'] ?? true) ? 'Tersedia' : 'Sold Out'];
            }
        }
        usort($rows, fn ($a, $b) => strcmp($a['category'], $b['category']) ?: strcmp($a['name'], $b['name']));

        return [
            'columns' => [self::col('name', 'Produk'), self::col('category', 'Kategori'), self::col('brand', 'Brand'), self::col('price', 'Harga', 'money'), self::col('status', 'Status')],
            'rows' => $rows,
        ];
    }

    private static function status(array $i): string
    {
        $s = (float) $i['stock'];
        $min = (float) ($i['min_stock'] ?? 0);

        return $s <= 0 ? 'Habis' : ($s <= $min ? 'Menipis' : 'Aman');
    }

    private static function r_stock_remaining(array $ctx): array
    {
        $rows = array_map(fn ($i) => ['name' => $i['name'], 'uom' => $i['uom'], 'stock' => (float) $i['stock'], 'min_stock' => (float) ($i['min_stock'] ?? 0), 'status' => self::status($i)], $ctx['ingredients'] ?? []);
        usort($rows, fn ($a, $b) => strcmp($a['name'], $b['name']));

        return [
            'columns' => [self::col('name', 'Bahan Baku'), self::col('uom', 'Satuan'), self::col('stock', 'Sisa Stok', 'qty'), self::col('min_stock', 'Batas Minimum', 'qty'), self::col('status', 'Status')],
            'rows' => $rows,
        ];
    }

    private static function r_stock_uom(array $ctx): array
    {
        $g = [];
        foreach ($ctx['ingredients'] ?? [] as $i) {
            $g[$i['uom']] ??= ['uom' => $i['uom'], 'count' => 0, 'stock' => 0.0];
            $g[$i['uom']]['count']++;
            $g[$i['uom']]['stock'] += (float) $i['stock'];
        }
        ksort($g);

        return [
            'columns' => [self::col('uom', 'Satuan (UOM)'), self::col('count', 'Jumlah Bahan', 'int'), self::col('stock', 'Total Sisa Stok', 'qty')],
            'rows' => array_values($g),
        ];
    }

    private static function r_stock_by_date(array $ctx): array
    {
        $asOf = $ctx['as_of'] ?? ($ctx['to'] ?? date('Y-m-d'));
        $bal = [];
        foreach ($ctx['movements'] ?? [] as $m) {
            if (substr($m['occurred_at'], 0, 10) > $asOf) {
                continue;
            }
            $bal[$m['ingredient_id']] = ($bal[$m['ingredient_id']] ?? 0) + ($m['type'] === 'in' ? 1 : -1) * (float) $m['qty'];
        }
        $rows = array_map(fn ($i) => ['name' => $i['name'], 'uom' => $i['uom'], 'date' => $asOf, 'stock' => round($bal[$i['id']] ?? 0, 3)], $ctx['ingredients'] ?? []);
        usort($rows, fn ($a, $b) => strcmp($a['name'], $b['name']));

        return [
            'columns' => [self::col('name', 'Bahan Baku'), self::col('uom', 'Satuan'), self::col('date', 'Per Tanggal'), self::col('stock', 'Qty Stok', 'qty')],
            'rows' => $rows,
        ];
    }

    private static function moves(array $ctx, string $type): array
    {
        $rows = [];
        foreach ($ctx['movements'] ?? [] as $m) {
            if ($m['type'] === $type) {
                $rows[] = ['date' => $m['occurred_at'], 'name' => $m['ingredient'], 'qty' => (float) $m['qty'], 'uom' => $m['uom'], 'source' => self::sourceLabel($m['source']), 'note' => $m['note'] ?? ''];
            }
        }
        usort($rows, fn ($a, $b) => strcmp($b['date'], $a['date']));

        return $rows;
    }

    private static function sourceLabel(string $s): string
    {
        return ['purchase' => 'Pembelian', 'order' => 'Penjualan (otomasi)', 'adjustment' => 'Penyesuaian', 'waste' => 'Terbuang/Rusak', 'opening' => 'Stok awal'][$s] ?? $s;
    }

    private static function r_stock_in(array $ctx): array
    {
        return ['columns' => [self::col('date', 'Waktu'), self::col('name', 'Bahan Baku'), self::col('qty', 'Qty Masuk', 'qty'), self::col('uom', 'Satuan'), self::col('source', 'Sumber'), self::col('note', 'Catatan')], 'rows' => self::moves($ctx, 'in')];
    }

    private static function r_stock_out(array $ctx): array
    {
        return ['columns' => [self::col('date', 'Waktu'), self::col('name', 'Bahan Baku'), self::col('qty', 'Qty Keluar', 'qty'), self::col('uom', 'Satuan'), self::col('source', 'Sumber'), self::col('note', 'Catatan')], 'rows' => self::moves($ctx, 'out')];
    }

    private static function r_product_out(array $ctx): array
    {
        $g = [];
        foreach ($ctx['movements'] ?? [] as $m) {
            if ($m['type'] !== 'out') {
                continue;
            }
            $k = $m['ingredient_id'];
            $g[$k] ??= ['name' => $m['ingredient'], 'uom' => $m['uom'], 'auto' => 0.0, 'other' => 0.0];
            $g[$k][$m['source'] === 'order' ? 'auto' : 'other'] += (float) $m['qty'];
        }
        $rows = array_values(array_map(fn ($r) => $r + ['total' => $r['auto'] + $r['other']], $g));
        usort($rows, fn ($a, $b) => $b['total'] <=> $a['total'] ?: strcmp($a['name'], $b['name']));

        return [
            'columns' => [self::col('name', 'Bahan Baku'), self::col('uom', 'Satuan'), self::col('auto', 'Keluar via Penjualan', 'qty'), self::col('other', 'Keluar Lainnya', 'qty'), self::col('total', 'Total Keluar', 'qty')],
            'rows' => $rows,
        ];
    }

    private static function r_stock_alert(array $ctx): array
    {
        $rows = [];
        foreach ($ctx['ingredients'] ?? [] as $i) {
            if ((float) $i['stock'] <= (float) ($i['min_stock'] ?? 0)) {
                $rows[] = ['name' => $i['name'], 'uom' => $i['uom'], 'stock' => (float) $i['stock'], 'min_stock' => (float) ($i['min_stock'] ?? 0), 'status' => self::status($i)];
            }
        }
        usort($rows, fn ($a, $b) => $a['stock'] <=> $b['stock'] ?: strcmp($a['name'], $b['name']));

        return [
            'columns' => [self::col('name', 'Bahan Baku'), self::col('uom', 'Satuan'), self::col('stock', 'Sisa Stok', 'qty'), self::col('min_stock', 'Batas Minimum', 'qty'), self::col('status', 'Status')],
            'rows' => $rows,
            'note' => $rows ? null : 'Semua stok bahan baku masih di atas batas minimum.',
        ];
    }

    private static function r_manual_usage(array $ctx): array
    {
        $rows = array_map(fn ($u) => ['date' => $u['used_at'], 'name' => $u['item_name'], 'qty' => (float) $u['qty'], 'uom' => $u['uom'], 'user' => $u['user_name'] ?? '', 'note' => $u['note'] ?? ''], $ctx['usages'] ?? []);
        usort($rows, fn ($a, $b) => strcmp($b['date'], $a['date']));

        return [
            'columns' => [self::col('date', 'Waktu'), self::col('name', 'Bahan'), self::col('qty', 'Takaran', 'qty'), self::col('uom', 'Satuan'), self::col('user', 'Dicatat oleh'), self::col('note', 'Catatan')],
            'rows' => $rows,
            'note' => 'Catatan manual dari kasir/pegawai; tidak mengurangi stok otomasi.',
        ];
    }
}
