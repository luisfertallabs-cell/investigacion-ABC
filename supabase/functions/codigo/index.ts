// Edge Function "codigo": solicitud para administrar un programa.
//
// Un integrante aceptado pide administrar el programa. La función genera un código de
// 6 dígitos, guarda solo su huella sha256(código || id de la solicitud) en admin_requests
// (con service role) y lo manda por correo al dueño de la plataforma con Resend. Si el
// dueño autoriza, le entrega el código a la persona, que lo escribe en el programa
// (RPC redeem_admin_code). El código nunca vuelve al navegador de quien lo pide.
//
// Recibe { program_id } con el JWT del usuario y responde { ok, expires_at } o { error }.
//
// Secrets: RESEND_API_KEY y OWNER_EMAIL (obligatorios), RESEND_FROM (opcional,
// por omisión "SARA <onboarding@resend.dev>"), SITE_URL (opcional, enlace en el correo).

import { createClient } from 'npm:@supabase/supabase-js@2'

const DAILY_LIMIT = 3

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

async function sha256hex(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function sixDigits() {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return String(a[0] % 1_000_000).padStart(6, '0')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const resendKey = Deno.env.get('RESEND_API_KEY')
  const owner = Deno.env.get('OWNER_EMAIL')
  if (!resendKey || !owner) {
    return json(503, { error: 'El envío de códigos no está configurado. Faltan RESEND_API_KEY u OWNER_EMAIL en los secrets.' })
  }

  const auth = req.headers.get('Authorization') ?? ''
  const url = Deno.env.get('SUPABASE_URL')!
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json(401, { error: 'Sesión no válida' })

  let body: { program_id?: string }
  try { body = await req.json() } catch { return json(400, { error: 'Solicitud no válida' }) }
  const pid = String(body.program_id ?? '')
  if (!/^[0-9a-f-]{36}$/.test(pid)) return json(400, { error: 'Programa no válido' })

  // Con el cliente del usuario (RLS): debe ser integrante aceptado.
  const { data: me } = await db.from('program_members').select('role, status').eq('program_id', pid).eq('user_id', user.id).maybeSingle()
  if (!me || me.status !== 'aceptado') return json(403, { error: 'Primero debes ser integrante aceptado del programa' })
  if (me.role === 'admin') return json(400, { error: 'Ya administras este programa' })

  const since = new Date(Date.now() - 86400000).toISOString()
  const { count } = await admin.from('admin_requests').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since)
  if ((count ?? 0) >= DAILY_LIMIT) return json(429, { error: `Solo puedes pedir ${DAILY_LIMIT} códigos en 24 horas` })

  const [{ data: program }, { data: profile }] = await Promise.all([
    admin.from('programs').select('name').eq('id', pid).maybeSingle(),
    admin.from('profiles').select('full_name, residency_year').eq('id', user.id).maybeSingle(),
  ])
  if (!program) return json(404, { error: 'Programa no encontrado' })

  // Las solicitudes anteriores pendientes dejan de valer.
  await admin.from('admin_requests').update({ status: 'vencida' }).eq('user_id', user.id).eq('program_id', pid).eq('status', 'pendiente')

  const id = crypto.randomUUID()
  const code = sixDigits()
  const expires = new Date(Date.now() + 72 * 3600 * 1000).toISOString()
  const { error: insErr } = await admin.from('admin_requests').insert({
    id, program_id: pid, user_id: user.id, code_hash: await sha256hex(code + id), expires_at: expires,
  })
  if (insErr) return json(500, { error: 'No se pudo registrar la solicitud. ¿Ya se aplicó la migración de programas?' })

  const name = profile?.full_name || 'Un residente'
  const year = profile?.residency_year ? `R${profile.residency_year}` : ''
  const site = Deno.env.get('SITE_URL') ?? ''
  const html = `<div style="font-family:Georgia,serif;color:#1B2A4A;max-width:520px">
<p style="letter-spacing:.2em;font-size:13px;color:#D4704C">SARA</p>
<h2 style="font-weight:normal">Solicitud para administrar un programa</h2>
<p><b>${esc(name)}</b>${year ? ` (${esc(year)}, ${esc(user.email ?? '')})` : ` (${esc(user.email ?? '')})`} pidió administrar <b>${esc(program.name)}</b>.</p>
<p>Si lo autorizas, entrégale este código. Vence en 72 horas y admite 5 intentos.</p>
<p style="font-size:32px;letter-spacing:.3em;font-family:monospace">${code}</p>
<p style="color:#666;font-size:13px">Si no lo autorizas, ignora este correo: sin el código no obtiene permisos.${site ? ` <a href="${esc(site)}">Abrir SARA</a>` : ''}</p>
</div>`

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('RESEND_FROM') || 'SARA <onboarding@resend.dev>',
      to: [owner],
      subject: `SARA: ${name} pide administrar ${program.name}`,
      html,
      text: `${name} pidió administrar ${program.name}. Código: ${code} (vence en 72 horas).`,
    }),
  })
  if (!r.ok) {
    await admin.from('admin_requests').update({ status: 'vencida' }).eq('id', id)
    console.error('Resend', r.status, await r.text())
    return json(502, { error: 'No se pudo enviar el correo de autorización. Revisa RESEND_API_KEY y RESEND_FROM.' })
  }
  return json(200, { ok: true, expires_at: expires })
})
