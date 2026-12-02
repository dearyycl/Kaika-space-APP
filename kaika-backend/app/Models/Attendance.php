<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;

class Attendance extends Model
{
    protected $fillable = ['employee_id', 'work_date', 'check_in_at', 'check_out_at', 'check_in_photo', 'check_out_photo', 'note', 'is_manual'];

    protected $casts = ['work_date' => 'date', 'check_in_at' => 'datetime', 'check_out_at' => 'datetime', 'is_manual' => 'boolean'];

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    /** Total menit kerja; null bila belum lengkap (lupa masuk / belum pulang). */
    public function workedMinutes(): ?int
    {
        if (! $this->check_in_at || ! $this->check_out_at) {
            return null;
        }

        return max(0, (int) floor($this->check_in_at->diffInSeconds($this->check_out_at, true) / 60));
    }

    public function toApi(): array
    {
        $tz = config('app.timezone');
        $url = fn (?string $p) => $p ? Storage::disk('public')->url($p) : null;

        return [
            'id' => $this->id,
            'employee_id' => $this->employee_id,
            'employee' => $this->employee?->name,
            'work_date' => $this->work_date?->format('Y-m-d'),
            'check_in' => $this->check_in_at?->timezone($tz)->format('H:i'),
            'check_out' => $this->check_out_at?->timezone($tz)->format('H:i'),
            'minutes' => $this->workedMinutes(),
            'check_in_photo' => $url($this->check_in_photo),
            'check_out_photo' => $url($this->check_out_photo),
            'note' => $this->note,
            'is_manual' => $this->is_manual,
        ];
    }
}
