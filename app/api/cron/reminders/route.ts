import { getBot } from '@/lib/bot'
import { deliverDueReminders } from '@/lib/reminders'

export const maxDuration = 60
export const runtime = 'nodejs'

// Vercel Cron backstop for reminder delivery. The PRIMARY path is
// opportunistic (see app/api/webhook/route.ts) — Vercel Hobby only allows
// one cron per day, so this exists to flush reminders that came due while
// the bot received no traffic at all.
//
// Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` when
// CRON_SECRET is set. Fail closed if it isn't configured.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers.get('authorization')
  if (!secret || auth !== `Bearer ${secret}`) {
    console.warn('[cron] reminder delivery rejected: missing/invalid CRON_SECRET')
    return new Response('Unauthorized', { status: 401 })
  }

  try {
    const sent = await deliverDueReminders(getBot())
    return Response.json({ ok: true, sent })
  } catch (err) {
    console.error('[cron] reminder delivery failed:', err)
    return new Response('Error', { status: 500 })
  }
}
