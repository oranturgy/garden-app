import { getDb, toObjects, toObject, initSchema } from '@/lib/db'
import Link from 'next/link'
import { Sprout, Droplets, Bug, Apple, AlertTriangle } from 'lucide-react'
import { addDays, jerusalemToday, rainTierLabel } from '@/lib/rain'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  await initSchema()
  const db = getDb()
  const today = jerusalemToday()

  const [plantsResult, wateringResult, pestsResult, needsWaterResult, heatAlertResult, rainEventResult, frostAlertResult] = await Promise.all([
    db.execute('SELECT COUNT(*) AS n FROM plants'),
    db.execute(`
      SELECT w.*, p.name AS plant_name FROM watering_logs w
      JOIN plants p ON p.id = w.plant_id
      ORDER BY w.watered_at DESC LIMIT 5
    `),
    db.execute(`
      SELECT pl.*, p.name AS plant_name FROM pest_logs pl
      JOIN plants p ON p.id = pl.plant_id
      WHERE pl.resolved = 0
      ORDER BY pl.observed_at DESC
    `),
    db.execute({ args: [today], sql: `
      SELECT name, water_frequency_days, days_since FROM (
        SELECT p.name, p.water_frequency_days,
          CAST(ROUND((julianday('now') - julianday(
            (SELECT watered_at FROM watering_logs WHERE plant_id = p.id ORDER BY watered_at DESC LIMIT 1)
          ))) AS INTEGER) AS days_since
        FROM plants p
        WHERE p.auto_watered = 0
          AND (p.rain_skip_until IS NULL OR p.rain_skip_until <= ?)
      )
      WHERE days_since >= water_frequency_days OR days_since IS NULL
      ORDER BY days_since DESC
      LIMIT 9
    ` }),
    db.execute(`SELECT * FROM heat_alerts WHERE resolved = 0 ORDER BY alert_date DESC LIMIT 1`),
    db.execute({
      sql: `SELECT * FROM rain_events WHERE rain_date >= ? OR (skip_until IS NOT NULL AND skip_until > ?) ORDER BY rain_date DESC LIMIT 1`,
      args: [addDays(today, -2), today],
    }),
    // Tonight's alert, or last night's (so the morning banner reminds to take the covers off)
    db.execute({
      sql: `SELECT * FROM frost_alerts WHERE resolved = 0 AND night_date >= ? ORDER BY night_date DESC LIMIT 1`,
      args: [addDays(today, -1)],
    }),
  ])

  const plantCount = Number((plantsResult.rows[0] as unknown as Record<string, unknown>)['n'] ?? 0)
  const recentWatering = toObjects(wateringResult) as Array<{ id: number; plant_name: string; watered_at: string }>
  const openPests = toObjects(pestsResult) as Array<{ id: number; plant_name: string; pest_or_disease: string; severity: string }>
  const needsWater = toObjects(needsWaterResult) as Array<{ name: string; water_frequency_days: number; days_since: number | null }>
  const heatAlert = toObject(heatAlertResult) as { id: number; alert_date: string; max_temp_c: number } | null
  const rainEvent = toObject(rainEventResult) as { rain_date: string; rain_mm: number; tier: string; skip_until: string | null; plants_credited: string | null } | null
  const frostAlert = toObject(frostAlertResult) as { night_date: string; min_temp_c: number } | null

  return (
    <div>
      <h1 className="text-2xl font-bold text-green-900 mb-6">Garden Dashboard</h1>

      {frostAlert && (
        <Link href="/plan" className="block bg-indigo-50 border border-indigo-200 rounded-xl p-4 mb-6 hover:border-indigo-300 transition-colors">
          {frostAlert.night_date === today ? (
            <>
              <p className="font-semibold text-indigo-800">
                🥶 Cold night tonight — down to {frostAlert.min_temp_c}°C
              </p>
              <p className="text-xs text-indigo-700 mt-0.5">Before dark: sheet tents on the Banana + Tibouchina, wrap the Papaya trunks, move outdoor pots to the house wall.</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-indigo-800">
                ☀️ Cold night is over ({frostAlert.min_temp_c}°C) — take the covers off
              </p>
              <p className="text-xs text-indigo-700 mt-0.5">Remove the sheets and trunk wraps once the sun is up, then tick the task done.</p>
            </>
          )}
          <p className="text-xs text-indigo-600 mt-1">Tap to see the full steps in the Plan tab →</p>
        </Link>
      )}

      {heatAlert && (
        <Link href="/plan" className="block bg-red-50 border border-red-200 rounded-xl p-4 mb-6 hover:border-red-300 transition-colors">
          <p className="font-semibold text-red-800 flex items-center gap-2">
            🌡️ Hit {heatAlert.max_temp_c}°C on {heatAlert.alert_date} — water extra deeply today
          </p>
          <p className="text-xs text-red-600 mt-0.5">Tap to see the watering amounts in the Plan tab →</p>
        </Link>
      )}

      {rainEvent && (
        <Link href="/watering" className="block bg-sky-50 border border-sky-200 rounded-xl p-4 mb-6 hover:border-sky-300 transition-colors">
          <p className="font-semibold text-sky-800">
            🌧️ {rainEvent.rain_mm} mm of rain on {rainEvent.rain_date} — watering plan updated
          </p>
          <p className="text-xs text-sky-700 mt-0.5">{rainTierLabel(rainEvent.tier)}{rainEvent.skip_until ? ` (until ${rainEvent.skip_until})` : ''}.</p>
          {rainEvent.plants_credited && (
            <p className="text-xs text-sky-600 mt-1">Counted as watered: {rainEvent.plants_credited}</p>
          )}
          <p className="text-xs text-sky-600 mt-1">Drip, indoor and under-roof plants are unchanged — water those as usual.</p>
        </Link>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
        <StatCard icon={<Sprout className="w-6 h-6 text-green-600" />} label="Plants" value={plantCount} href="/plants" />
        <StatCard icon={<Bug className="w-6 h-6 text-amber-600" />} label="Open pest issues" value={openPests.length} href="/pests" />
      </div>

      <div className="grid sm:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-stone-200 p-5">
          <h2 className="font-semibold text-stone-700 mb-3 flex items-center gap-2">
            <Droplets className="w-4 h-4 text-blue-500" /> Needs watering
          </h2>
          {needsWater.length === 0
            ? <p className="text-sm text-stone-400">All plants are watered.</p>
            : <ul className="space-y-2">
                {needsWater.map(p => (
                  <li key={p.name} className="flex justify-between text-sm">
                    <span className="font-medium">{p.name}</span>
                    <span className="text-stone-500">
                      {p.days_since === null ? 'Never watered' : `${p.days_since}d ago (every ${p.water_frequency_days}d)`}
                    </span>
                  </li>
                ))}
              </ul>
          }
          <Link href="/watering" className="mt-3 inline-block text-xs text-green-700 hover:underline">Log watering →</Link>
        </section>

        <section className="bg-white rounded-xl border border-stone-200 p-5">
          <h2 className="font-semibold text-stone-700 mb-3 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" /> Open pest issues
          </h2>
          {openPests.length === 0
            ? <p className="text-sm text-stone-400">No active pest issues.</p>
            : <ul className="space-y-2">
                {openPests.map(p => (
                  <li key={p.id} className="flex justify-between text-sm">
                    <span className="font-medium">{p.plant_name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      p.severity === 'high' ? 'bg-red-100 text-red-700' :
                      p.severity === 'medium' ? 'bg-amber-100 text-amber-700' :
                      'bg-yellow-50 text-yellow-700'
                    }`}>{p.pest_or_disease}</span>
                  </li>
                ))}
              </ul>
          }
          <Link href="/pests" className="mt-3 inline-block text-xs text-green-700 hover:underline">Manage pests →</Link>
        </section>

        <section className="bg-white rounded-xl border border-stone-200 p-5 sm:col-span-2">
          <h2 className="font-semibold text-stone-700 mb-3 flex items-center gap-2">
            <Apple className="w-4 h-4 text-emerald-500" /> Recent watering
          </h2>
          {recentWatering.length === 0
            ? <p className="text-sm text-stone-400">No watering logs yet.</p>
            : <ul className="divide-y divide-stone-100">
                {recentWatering.map(w => (
                  <li key={w.id} className="py-2 flex justify-between text-sm">
                    <span className="font-medium">{w.plant_name}</span>
                    <span className="text-stone-500">{new Date(w.watered_at).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
          }
        </section>
      </div>
    </div>
  )
}

function StatCard({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: number; href: string }) {
  return (
    <Link href={href} className="bg-white rounded-xl border border-stone-200 p-4 flex items-center gap-3 hover:border-green-400 transition-colors">
      {icon}
      <div>
        <p className="text-2xl font-bold text-stone-800">{value}</p>
        <p className="text-xs text-stone-500">{label}</p>
      </div>
    </Link>
  )
}
