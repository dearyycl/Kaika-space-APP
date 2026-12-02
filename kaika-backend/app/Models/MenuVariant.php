<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MenuVariant extends Model
{
    protected $fillable = ['menu_id', 'type', 'name', 'price', 'is_active', 'sort_order'];

    protected $casts = ['price' => 'integer', 'is_active' => 'boolean'];

    public function toApi(): array
    {
        return ['id' => $this->id, 'type' => $this->type, 'name' => $this->name, 'price' => $this->price, 'is_active' => $this->is_active];
    }
}
