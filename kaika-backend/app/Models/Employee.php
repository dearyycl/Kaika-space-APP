<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Employee extends Model
{
    protected $fillable = ['name', 'position', 'pin', 'hourly_wage', 'is_active'];

    protected $hidden = ['pin'];

    protected $casts = ['hourly_wage' => 'integer', 'is_active' => 'boolean'];

    public function attendances(): HasMany
    {
        return $this->hasMany(Attendance::class);
    }

    public function toApi(bool $withWage = false): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'position' => $this->position, 'is_active' => $this->is_active, 'has_pin' => $this->pin !== null]
            + ($withWage ? ['hourly_wage' => $this->hourly_wage] : []);
    }
}
