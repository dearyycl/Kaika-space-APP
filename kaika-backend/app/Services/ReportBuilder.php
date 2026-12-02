<?php

namespace App\Services;

use DateInterval;
use DateTimeImmutable;

/**
 * Penyusun Laporan Keuangan — PHP murni (array in, array out), tanpa Eloquent/Laravel,
 * supaya rumusnya mudah dibaca, diuji, dan dijelaskan.
 *
 * RUMUS (semua dalam Rupiah bulat):
 *   Pendapatan  = jumlah total_amount semua pesanan LUNAS pada rentang tanggal (berdasar waktu lunas)
 *   HPP         = jumlah (jumlah porsi x HPP per porsi) pada item pesanan
 *                 HPP per porsi = snapshot order_items.unit_cost; bila 0, memakai HPP menu saat ini (jika menu masih ada)
 *   Laba Kotor  = Pendapatan - HPP
 *   Biaya       = jumlah expenses.amount dengan tanggal biaya pada rentang yang sama
 *   Laba Bersih = Laba Kotor - Biaya
 *
 * Bentuk input:
 *   $orders   : [ ['id','order_number','paid_at'=>'Y-m-d H:i','customer_name','table_number','payment_method','total_amount',
 *                  'items'=>[ ['menu_id','menu_name','quantity','unit_price','unit_cost','menu_cost','category','brand','options_text','notes'] ]] ]
 *   $expenses : [ ['id','spent_on'=>'Y-m-d','category','description','amount'] ]
 *   $catalog  : menu yang sedang dijual: [ ['id','name','category','brand'] ]   (untuk daftar "paling tidak laku")
 */
class ReportBuilder
{
    public const METHODS = ['cash', 'qris', 'qris_manual', 'edc_bri', 'transfer_bca', 'edc_mandiri', 'debit'];
    public const MAX_BUCKETS = 400;

    public static function build(array $orders, array $expenses, array $catalog, ?string $from = null, ?string $to = null): array
    {
        usort($orders, fn ($a, $b) => [$b['paid_at'], $b['id']] <=> [$a['paid_at'], $a['id']]);

        $revenue = 0;
        $cogs = 0;
        $itemsSold = 0;
        $methods = array_fill_keys(self::METHODS, ['revenue' => 0, 'orders' => 0]);
        $sales = [];      // key menu => ['name','menu_id','category','brand','quantity','revenue']
        $byCategory = [];
        $byBrand = [];
        $byHour = [];
        $byCashier = [];
        $tx = [];

        foreach ($orders as $o) {
            $orderCogs = 0;
            $lines = [];

            foreach ($o['items'] as $i) {
                $qty = (int) $i['quantity'];
                $lineRev = $qty * (int) $i['unit_price'];
                $unitCost = (int) ($i['unit_cost'] ?? 0) > 0 ? (int) $i['unit_cost'] : (int) ($i['menu_cost'] ?? 0);
                $orderCogs += $qty * $unitCost;
                $itemsSold += $qty;

                $key = isset($i['menu_id']) && $i['menu_id'] !== null ? 'id:' . $i['menu_id'] : 'name:' . $i['menu_name'];
                $category = $i['category'] ?? 'Lainnya';
                $brand = $i['brand'] ?? 'Lainnya';

                $sales[$key] ??= ['name' => $i['menu_name'], 'menu_id' => $i['menu_id'] ?? null, 'category' => $category, 'brand' => $brand, 'quantity' => 0, 'revenue' => 0];
                $sales[$key]['quantity'] += $qty;
                $sales[$key]['revenue'] += $lineRev;

                $byCategory[$category] ??= ['name' => $category, 'brand' => $brand, 'quantity' => 0, 'revenue' => 0];
                $byCategory[$category]['quantity'] += $qty;
                $byCategory[$category]['revenue'] += $lineRev;

                $byBrand[$brand] ??= ['name' => $brand, 'quantity' => 0, 'revenue' => 0];
                $byBrand[$brand]['quantity'] += $qty;
                $byBrand[$brand]['revenue'] += $lineRev;

                $lines[] = [
                    'menu_name' => $i['menu_name'],
                    'quantity' => $qty,
                    'unit_price' => (int) $i['unit_price'],
                    'subtotal' => $lineRev,
                    'options_text' => $i['options_text'] ?? '',
                    'notes' => $i['notes'] ?? null,
                ];
            }

            $total = (int) $o['total_amount'];
            $revenue += $total;
            $cogs += $orderCogs;

            // Dual Payment: tiap metode dihitung sebesar nominalnya sendiri. Order tanpa rincian = 1 metode senilai total.
            $pays = $o['payments'] ?? [];
            if (! $pays) {
                $pays = [['method' => $o['payment_method'] ?? 'cash', 'amount' => $total]];
            }
            foreach ($pays as $p) {
                $m = in_array($p['method'], self::METHODS, true) ? $p['method'] : 'cash';
                $methods[$m]['revenue'] += (int) $p['amount'];
                $methods[$m]['orders']++;
            }

            $cn = $o['cashier'] ?? 'Self-Order / Tanpa Kasir';
            $byCashier[$cn] ??= ['name' => $cn, 'orders' => 0, 'revenue' => 0, 'cash' => 0, 'non_cash' => 0];
            $byCashier[$cn]['orders']++;
            $byCashier[$cn]['revenue'] += $total;
            foreach ($pays as $p) {
                $byCashier[$cn][$p['method'] === 'cash' ? 'cash' : 'non_cash'] += (int) $p['amount'];
            }

            $hour = substr($o['paid_at'], 11, 2);
            $byHour[$hour] ??= ['hour' => $hour, 'orders' => 0, 'revenue' => 0];
            $byHour[$hour]['orders']++;
            $byHour[$hour]['revenue'] += $total;

            $tx[] = [
                'id' => $o['id'],
                'order_number' => $o['order_number'],
                'created_at' => $o['paid_at'],
                'customer_name' => $o['customer_name'],
                'table_number' => $o['table_number'],
                'payment_method' => $o['payment_method'],
                'cashier' => $cn,
                'payments' => $pays,
                'total_amount' => $total,
                'cogs' => $orderCogs,
                'gross_profit' => $total - $orderCogs,
                'items' => $lines,
            ];
        }

        usort($expenses, fn ($a, $b) => [$b['spent_on'], $b['id']] <=> [$a['spent_on'], $a['id']]);
        $expensesTotal = 0;
        foreach ($expenses as $e) {
            $expensesTotal += (int) $e['amount'];
        }

        $orderCount = count($orders);
        $gross = $revenue - $cogs;
        $net = $gross - $expensesTotal;

        foreach ($methods as $k => $v) {
            $methods[$k]['share'] = self::pct($v['revenue'], $revenue);
        }

        return [
            'period' => ['from' => $from, 'to' => $to],
            'summary' => [
                'total_revenue' => $revenue,
                'total_orders' => $orderCount,
                'average' => $orderCount ? (int) round($revenue / $orderCount) : 0,
                'items_sold' => $itemsSold,
                'cogs' => $cogs,
                'gross_profit' => $gross,
                'gross_margin' => self::pct($gross, $revenue),
                'expenses_total' => $expensesTotal,
                'net_profit' => $net,
                'net_margin' => self::pct($net, $revenue),
                'by_method' => $methods,
            ],
            'daily' => self::daily($orders, $from, $to),
            'top_items' => self::topItems($sales, $itemsSold),
            'bottom_items' => self::bottomItems($sales, $catalog),
            'by_category' => self::rank($byCategory, 'revenue', $revenue),
            'by_brand' => self::rank($byBrand, 'revenue', $revenue),
            'by_hour' => self::hours($byHour, $orderCount),
            'by_cashier' => self::byCashier($byCashier, $revenue),
            'expenses' => array_values(array_map(fn ($e) => [
                'id' => $e['id'],
                'spent_on' => $e['spent_on'],
                'category' => $e['category'],
                'description' => $e['description'] ?? null,
                'amount' => (int) $e['amount'],
            ], $expenses)),
            'transactions' => $tx,
        ];
    }

    /**
     * Menu terlaris per kategori (mis. Tea Base, Pastry). Tanpa HPP — aman untuk Kasir.
     * @return array<int, array{category:string, brand:string, items: array}>
     */
    public static function topByCategory(array $orders, int $limit = 5): array
    {
        $cat = [];
        foreach ($orders as $o) {
            foreach ($o['items'] as $i) {
                $c = $i['category'] ?? 'Lainnya';
                $cat[$c]['brand'] = $i['brand'] ?? 'Lainnya';
                $row = &$cat[$c]['items'][$i['menu_name']];
                $row ??= ['name' => $i['menu_name'], 'quantity' => 0, 'revenue' => 0];
                $row['quantity'] += (int) $i['quantity'];
                $row['revenue'] += (int) $i['quantity'] * (int) $i['unit_price'];
                unset($row);
            }
        }
        $out = [];
        foreach ($cat as $name => $c) {
            $items = array_values($c['items']);
            usort($items, fn ($a, $b) => [$b['quantity'], $b['revenue'], $a['name']] <=> [$a['quantity'], $a['revenue'], $b['name']]);
            $out[] = ['category' => $name, 'brand' => $c['brand'], 'quantity' => array_sum(array_column($items, 'quantity')), 'items' => array_slice($items, 0, $limit)];
        }
        usort($out, fn ($a, $b) => [$b['quantity'], $a['category']] <=> [$a['quantity'], $b['category']]);

        return $out;
    }

    /** Penjualan per kasir, urut pendapatan terbesar. */
    private static function byCashier(array $rows, int $revenue): array
    {
        $rows = array_values($rows);
        usort($rows, fn ($a, $b) => [$b['revenue'], $a['name']] <=> [$a['revenue'], $b['name']]);

        return array_map(fn ($r) => $r + ['average' => $r['orders'] ? (int) round($r['revenue'] / $r['orders']) : 0, 'share' => self::pct($r['revenue'], $revenue)], $rows);
    }

    /** Persentase 1 desimal; 0 bila pembagi 0. */
    public static function pct(int $part, int $whole): float
    {
        return $whole > 0 ? round($part * 100 / $whole, 1) : 0.0;
    }

    /**
     * Tren penjualan, sudah diisi nol pada hari tanpa penjualan.
     * <= 92 hari -> per hari; lebih panjang -> per bulan.
     */
    private static function daily(array $orders, ?string $from, ?string $to): array
    {
        $dates = array_map(fn ($o) => substr($o['paid_at'], 0, 10), $orders);
        $start = $from ?: ($dates ? min($dates) : null);
        $end = $to ?: ($dates ? max($dates) : null);
        if ($start === null || $end === null) {
            return [];
        }
        if ($end < $start) {
            [$start, $end] = [$end, $start];
        }

        $s = new DateTimeImmutable($start);
        $e = new DateTimeImmutable($end);
        $monthly = $s->diff($e)->days > 92;

        $buckets = [];
        if ($monthly) {
            $cur = $s->modify('first day of this month');
            $last = $e->modify('first day of this month');
            while ($cur <= $last) {
                $buckets[$cur->format('Y-m')] = ['date' => $cur->format('Y-m'), 'revenue' => 0, 'orders' => 0, 'gross_profit' => 0];
                $cur = $cur->modify('first day of next month');
            }
        } else {
            for ($cur = $s; $cur <= $e; $cur = $cur->add(new DateInterval('P1D'))) {
                $buckets[$cur->format('Y-m-d')] = ['date' => $cur->format('Y-m-d'), 'revenue' => 0, 'orders' => 0, 'gross_profit' => 0];
            }
        }

        foreach ($orders as $o) {
            $key = $monthly ? substr($o['paid_at'], 0, 7) : substr($o['paid_at'], 0, 10);
            if (! isset($buckets[$key])) {
                continue; // di luar rentang
            }
            $cogs = 0;
            foreach ($o['items'] as $i) {
                $unit = (int) ($i['unit_cost'] ?? 0) > 0 ? (int) $i['unit_cost'] : (int) ($i['menu_cost'] ?? 0);
                $cogs += (int) $i['quantity'] * $unit;
            }
            $buckets[$key]['revenue'] += (int) $o['total_amount'];
            $buckets[$key]['orders']++;
            $buckets[$key]['gross_profit'] += (int) $o['total_amount'] - $cogs;
        }

        $out = array_values($buckets);
        if (count($out) > self::MAX_BUCKETS) {
            $out = array_slice($out, -self::MAX_BUCKETS);
        }

        return array_map(fn ($b) => $b + ['granularity' => $monthly ? 'month' : 'day'], $out);
    }

    /** Menu terlaris (jumlah porsi terbanyak), 10 teratas. */
    private static function topItems(array $sales, int $itemsSold): array
    {
        $rows = array_values($sales);
        usort($rows, function ($a, $b) {
            return $b['quantity'] <=> $a['quantity']
                ?: $b['revenue'] <=> $a['revenue']
                ?: strcmp($a['name'], $b['name']);
        });

        return array_map(fn ($r) => [
            'name' => $r['name'],
            'category' => $r['category'],
            'quantity' => $r['quantity'],
            'revenue' => $r['revenue'],
            'share' => self::pct($r['quantity'], $itemsSold),
        ], array_slice($rows, 0, 10));
    }

    /**
     * Menu paling tidak laku: dari SEMUA menu yang sedang dijual, urut jumlah terjual paling sedikit.
     * Menu yang tidak terjual sama sekali pada rentang itu ikut tampil dengan jumlah 0.
     */
    private static function bottomItems(array $sales, array $catalog): array
    {
        $rows = [];
        foreach ($catalog as $m) {
            $s = $sales['id:' . $m['id']] ?? null;
            $rows[] = [
                'name' => $m['name'],
                'category' => $m['category'] ?? '',
                'quantity' => $s['quantity'] ?? 0,
                'revenue' => $s['revenue'] ?? 0,
            ];
        }
        usort($rows, function ($a, $b) {
            return $a['quantity'] <=> $b['quantity']
                ?: $a['revenue'] <=> $b['revenue']
                ?: strcmp($a['name'], $b['name']);
        });

        return array_slice($rows, 0, 10);
    }

    /** Urutkan kelompok menurun berdasarkan $by dan hitung porsi (%) dari $whole. */
    private static function rank(array $groups, string $by, int $whole): array
    {
        $rows = array_values($groups);
        usort($rows, fn ($a, $b) => $b[$by] <=> $a[$by] ?: strcmp($a['name'], $b['name']));

        return array_map(fn ($r) => $r + ['share' => self::pct($r[$by], $whole)], $rows);
    }

    private static function hours(array $byHour, int $orderCount): array
    {
        $rows = array_values($byHour);
        usort($rows, fn ($a, $b) => $b['orders'] <=> $a['orders'] ?: strcmp($a['hour'], $b['hour']));

        return array_map(fn ($r) => [
            'hour' => $r['hour'],
            'label' => $r['hour'] . ':00 - ' . $r['hour'] . ':59',
            'orders' => $r['orders'],
            'revenue' => $r['revenue'],
            'share' => self::pct($r['orders'], $orderCount),
        ], $rows);
    }
}
