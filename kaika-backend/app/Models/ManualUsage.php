<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ManualUsage extends Model
{
    protected $fillable = ['shift_id', 'item_name', 'qty', 'uom', 'note', 'user_name', 'used_at'];

    protected $casts = ['qty' => 'float', 'used_at' => 'datetime'];

    public function toApi(): array
    {
        $tz = config('app.timezone');

        return [
            'id' => $this->id, 'shift_id' => $this->shift_id, 'item_name' => $this->item_name,
            'qty' => $this->qty, 'uom' => $this->uom, 'note' => $this->note, 'user_name' => $this->user_name,
            'used_at' => $this->used_at?->timezone($tz)->format('Y-m-d H:i'),
        ];
    }
}
