import { getDb, initSchema, toObject } from '@/lib/db'
import { addDays, jerusalemToday } from '@/lib/rain'
import { NextRequest } from 'next/server'

// Runs every afternoon (~15:00 Israel) so there is time to put the covers on before dark.
// Looks at the forecast for TONIGHT (18:00 today → 08:00 tomorrow). If the lowest hourly
// air temperature is below FROST_THRESHOLD_C, it creates a task + a dashboard banner.
// Air temperature is measured at 2 m; on clear, still nights the ground can be 2-3 °C colder,
// which is why the threshold is 4 °C and not 0 °C.
const FROST_THRESHOLD_C = 4
const LATITUDE = 31.2372
const LONGITUDE = 34.3572

// Covering is emergency-only (plants have survived 6 winters uncovered) — this is a heads-up, not a must.
const FROST_NOTES = `Cold night forecast - heads-up. The garden has survived 6 winters uncovered, so covering is optional.
THIS AFTERNOON: water the Banana, Tibouchina and Papaya if the soil is dry - moist soil gives off more heat at night.
POTS: move outdoor pots (Cranberry, strawberry boxes, balcony plants) next to the house wall or under the roof.
OPTIONAL, only if you want to (more useful the closer the forecast is to 0 C): drape an old sheet over the Banana, Tibouchina and/or the young Mango, all the way to the ground, edges weighed down with bricks or full water bottles; a string around the middle helps in wind. Never plastic directly on the leaves.
NEXT MORNING: take off anything you put on once the sun is up, move the pots back if you like, then tick this task done.`

function monthWeekFor(ymd: string): { month: string; week: number } {
  const day = Number(ymd.slice(8, 10))
  return { month: ymd.slice(0, 7), week: Math.min(4, Math.ceil(day / 7)) }
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = request.headers.get('authorization')
    if (auth !== `Bearer ${secret}`) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${LATITUDE}&longitude=${LONGITUDE}&hourly=temperature_2m&forecast_days=2&timezone=Asia%2FJerusalem`
  const weatherRes = await fetch(url)
  if (!weatherRes.ok) {
    return Response.json({ error: 'Weather fetch failed' }, { status: 502 })
  }
  const weather = await weatherRes.json()

  const tonight = jerusalemToday()
  const tomorrow = addDays(tonight, 1)
  const from = `${tonight}T18:00`
  const to = `${tomorrow}T08:00`

  const times: string[] = weather.hourly.time
  const temps: number[] = weather.hourly.temperature_2m
  let minTemp = Infinity
  let minAt = ''
  times.forEach((t, i) => {
    if (t >= from && t <= to && typeof temps[i] === 'number' && temps[i] < minTemp) {
      minTemp = temps[i]
      minAt = t
    }
  })

  if (!Number.isFinite(minTemp)) {
    return Response.json({ error: 'No forecast hours for tonight' }, { status: 502 })
  }
  minTemp = Math.round(minTemp * 10) / 10

  if (minTemp >= FROST_THRESHOLD_C) {
    return Response.json({ triggered: false, night: tonight, minTemp, minAt })
  }

  await initSchema()
  const db = getDb()

  try {
    await db.execute({
      sql: `INSERT INTO frost_alerts (night_date, min_temp_c) VALUES (?, ?)`,
      args: [tonight, minTemp],
    })
  } catch {
    return Response.json({ triggered: false, night: tonight, minTemp, reason: 'already alerted for this night' })
  }

  const { month, week } = monthWeekFor(tonight)
  const hour = minAt.slice(11, 16)
  const taskResult = await db.execute({
    sql: `INSERT INTO tasks (title, notes, category, month, week, done) VALUES (?, ?, ?, ?, ?, 0)`,
    args: [
      `🥶 Cold night ${tonight}: down to ${minTemp}°C (~${hour}) — water this afternoon, pots to the house wall`,
      FROST_NOTES,
      'general',
      month,
      week,
    ],
  })

  const taskId = Number(taskResult.lastInsertRowid)
  await db.execute({ sql: `UPDATE frost_alerts SET task_id = ? WHERE night_date = ?`, args: [taskId, tonight] })

  const alert = await db.execute({ sql: 'SELECT * FROM frost_alerts WHERE night_date = ?', args: [tonight] })
  return Response.json({ triggered: true, night: tonight, minTemp, minAt, taskId, alert: toObject(alert) })
}
