import { getDb, initSchema, toObject } from '@/lib/db'
import { NextRequest } from 'next/server'

export async function PATCH(request: NextRequest, ctx: RouteContext<'/api/tasks/[id]'>) {
  const { id } = await ctx.params
  const body = await request.json()
  await initSchema()
  const db = getDb()

  if (body.done !== undefined) {
    await db.execute({
      sql: `UPDATE tasks SET done_at = CASE WHEN ? = 1 THEN COALESCE(done_at, ?) ELSE NULL END WHERE id = ?`,
      args: [body.done ? 1 : 0, new Date().toISOString(), id],
    })
  }

  await db.execute({
    sql: `UPDATE tasks SET
            done  = COALESCE(?, done),
            title = COALESCE(?, title),
            notes = COALESCE(?, notes),
            category = COALESCE(?, category),
            month = COALESCE(?, month),
            week  = COALESCE(?, week)
          WHERE id = ?`,
    args: [
      body.done !== undefined ? (body.done ? 1 : 0) : null,
      body.title ?? null,
      body.notes !== undefined ? (body.notes ?? null) : null,
      body.category ?? null,
      body.month ?? null,
      body.week ?? null,
      id,
    ],
  })

  if (body.done) {
    await db.execute({ sql: `UPDATE heat_alerts SET resolved = 1 WHERE task_id = ?`, args: [id] })
    await db.execute({ sql: `UPDATE frost_alerts SET resolved = 1 WHERE task_id = ?`, args: [id] })
  }

  const task = await db.execute({ sql: 'SELECT * FROM tasks WHERE id = ?', args: [id] })
  return Response.json(toObject(task))
}

export async function DELETE(_req: NextRequest, ctx: RouteContext<'/api/tasks/[id]'>) {
  const { id } = await ctx.params
  const db = getDb()
  await db.execute({ sql: 'DELETE FROM tasks WHERE id = ?', args: [id] })
  return new Response(null, { status: 204 })
}
