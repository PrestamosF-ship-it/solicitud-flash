import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Headers': 'apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
const allowedDocTypes = new Set([...allowedImageTypes, 'application/pdf'])
const requiredFields = ['nombre_completo','documento_numero','fecha_nacimiento','ocupacion','telefono','pais','departamento','municipio','direccion','referencia_domicilio','otros_prestamos','monto_solicitado','destino_prestamo','referencia1_nombre','referencia1_telefono','referencia1_relacion','situacion_ingresos','tiene_garante']
const baseRequiredUploads = ['ci_anverso','ci_reverso','selfie_con_ci','foto_domicilio','comprobante_domicilio']

function corsFor(origin: string | null) {
  const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map(x => x.trim()).filter(Boolean)
  const local = !!origin && /^http:\/\/localhost(:\d+)?$/i.test(origin)
  // En producción se aceptan únicamente orígenes declarados en ALLOWED_ORIGINS.
  // localhost queda habilitado solo para pruebas locales.
  const allowed = !!origin && (configured.includes(origin) || local)
  return { ...corsHeaders, 'Access-Control-Allow-Origin': allowed ? origin! : 'null' }
}
function json(data: unknown, status = 200, headers: Record<string,string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } })
}
function safeText(v: unknown, max = 500) { return String(v ?? '').trim().slice(0, max) }
function extension(type: string) { return type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'application/pdf' ? 'pdf' : null }

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin')
  const cors = corsFor(origin)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405, cors)
  if (cors['Access-Control-Allow-Origin'] === 'null') return json({ error: 'Origen no autorizado.' }, 403, cors)

  let uploadedPaths: string[] = []
  let supabase: ReturnType<typeof createClient> | null = null
  try {
    const form = await req.formData()
    const payloadRaw = form.get('payload')
    if (typeof payloadRaw !== 'string' || payloadRaw.length > 30000) return json({ error: 'Formulario inválido.' }, 400, cors)
    const payload = JSON.parse(payloadRaw) as Record<string, unknown>
    if (safeText(payload.website, 200)) return json({ ok: true, application_code: 'PF-RECIBIDA' }, 200, cors)
    for (const field of requiredFields) if (!safeText(payload[field], 1000)) return json({ error: `Falta completar el campo obligatorio: ${field}.` }, 400, cors)
    if (!['con_ingresos','sin_ingresos'].includes(safeText(payload.situacion_ingresos, 30))) return json({ error: 'Indica si actualmente tienes ingresos.' }, 400, cors)
    if (payload.situacion_ingresos === 'con_ingresos') {
      for (const field of ['lugar_trabajo','actividad_economica','antiguedad_actividad','ingreso_mensual']) if (!safeText(payload[field], 1000)) return json({ error: `Falta completar el dato de ingresos: ${field}.` }, 400, cors)
    } else {
      payload.ingreso_mensual = 'Sin ingresos declarados'
    }
    if (!['si','no'].includes(safeText(payload.tiene_garante, 10))) return json({ error: 'Indica si presentarás un garante.' }, 400, cors)
    const guarantorFields = ['garante_nombre','garante_documento','garante_fecha_nacimiento','garante_telefono','garante_ocupacion','garante_domicilio','garante_departamento','garante_municipio','garante_situacion_ingresos']
    if (payload.tiene_garante === 'si') {
      for (const field of guarantorFields) if (!safeText(payload[field], 1000)) return json({ error: `Falta completar el dato del garante: ${field}.` }, 400, cors)
      if (payload.garante_situacion_ingresos === 'con_ingresos' && !safeText(payload.garante_ingreso_mensual, 100)) return json({ error: 'Indica el ingreso mensual aproximado del garante.' }, 400, cors)
      if (payload.garante_autorizacion_datos !== 'on') return json({ error: 'Confirma que el garante autorizó el uso de sus datos.' }, 400, cors)
    } else {
      for (const key of Object.keys(payload)) if (key.startsWith('garante_')) delete payload[key]
    }
    if (payload.declaracion_veracidad !== 'on' || payload.consentimiento_datos !== 'on' || payload.referencias_autorizadas !== 'on') return json({ error: 'Debes aceptar las declaraciones obligatorias.' }, 400, cors)
    const amount = Number(payload.monto_solicitado)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) return json({ error: 'El importe solicitado no es válido.' }, 400, cors)
    const birth = new Date(`${safeText(payload.fecha_nacimiento, 10)}T00:00:00Z`)
    if (Number.isNaN(birth.getTime())) return json({ error: 'La fecha de nacimiento no es válida.' }, 400, cors)
    const now = new Date()
    let age = now.getUTCFullYear() - birth.getUTCFullYear()
    const birthdayPassed = now.getUTCMonth() > birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() >= birth.getUTCDate())
    if (!birthdayPassed) age--
    if (age < 18 || age > 110) return json({ error: 'El solicitante debe tener al menos 18 años.' }, 400, cors)

    const files: { field: string; file: File }[] = []
    let total = 0
    for (const [field, value] of form.entries()) {
      if (!(value instanceof File) || value.size === 0) continue
      const ext = extension(value.type)
      if (!ext || !allowedDocTypes.has(value.type)) return json({ error: `Formato de archivo no permitido: ${field}.` }, 400, cors)
      if (value.size > 8 * 1024 * 1024) return json({ error: `El archivo ${field} supera 8 MB.` }, 400, cors)
      if (['ci_anverso','ci_reverso','selfie_con_ci','foto_domicilio','garante_ci_anverso','garante_ci_reverso','garante_selfie_con_ci','garante_foto_domicilio'].includes(field) && !allowedImageTypes.has(value.type)) return json({ error: `El archivo ${field} debe ser una imagen.` }, 400, cors)
      total += value.size
      files.push({ field, file: value })
    }
    if (total > 24 * 1024 * 1024) return json({ error: 'El tamaño total de los archivos supera 24 MB.' }, 400, cors)
    const requiredUploads = [...baseRequiredUploads]
    if (payload.situacion_ingresos === 'con_ingresos') requiredUploads.push('comprobante_ingresos')
    if (payload.tiene_garante === 'si') {
      requiredUploads.push('garante_ci_anverso','garante_ci_reverso','garante_selfie_con_ci','garante_foto_domicilio','garante_comprobante_domicilio')
      if (payload.garante_situacion_ingresos === 'con_ingresos') requiredUploads.push('garante_comprobante_ingresos')
    }
    for (const field of requiredUploads) if (!files.some(f => f.field === field)) return json({ error: `Falta adjuntar el documento obligatorio: ${field}.` }, 400, cors)

    const projectUrl = Deno.env.get('SUPABASE_URL')
    const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS')
    const secretKey = secretKeysRaw ? JSON.parse(secretKeysRaw)['default'] : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!projectUrl || !secretKey) throw new Error('La función no tiene configuradas las credenciales internas de Supabase.')
    supabase = createClient(projectUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })

    const submissionId = crypto.randomUUID()
    const applicationCode = `PF-${new Date().getUTCFullYear()}-${submissionId.slice(0,8).toUpperCase()}`
    const paths: Record<string,string> = {}
    for (const { field, file } of files) {
      const ext = extension(file.type)!
      const path = `${submissionId}/${field}-${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage.from('solicitudes-privadas').upload(path, file, { contentType: file.type, upsert: false, cacheControl: '0' })
      if (error) throw new Error(`No se pudo guardar el documento ${field}. ${error.message}`)
      uploadedPaths.push(path)
      paths[field] = path
    }

    const cleanedPayload: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(payload)) {
      if (key === 'website') continue
      cleanedPayload[key] = typeof value === 'string' ? safeText(value, 1500) : value
    }
    const { error: insertError } = await supabase.from('solicitudes_prestamo').insert({
      id: submissionId,
      codigo_solicitud: applicationCode,
      datos: cleanedPayload,
      archivos: paths,
      estado: 'recibida',
      consentimiento_fecha: new Date().toISOString(),
    })
    if (insertError) throw new Error(`No se pudo registrar la solicitud. ${insertError.message}`)

    // Notificación opcional por correo. Los documentos permanecen en Storage privado.
    const resendKey = Deno.env.get('RESEND_API_KEY')
    const notifyEmail = Deno.env.get('NOTIFY_EMAIL')
    const fromEmail = Deno.env.get('RESEND_FROM')
    let emailSent = false
    if (resendKey && notifyEmail && fromEmail) {
      const mailText = [
        'Nueva solicitud de PRÉSTAMOS FLASH',
        `Código: ${applicationCode}`,
        `Solicitante: ${safeText(payload.nombre_completo,140)}`,
        `Documento: ${safeText(payload.documento_numero,40)}`,
        `Teléfono: ${safeText(payload.telefono,35)}`,
        `Localidad: ${safeText(payload.municipio,100)}, ${safeText(payload.departamento,100)}`,
        `Importe: ${safeText(payload.moneda,8)} ${amount}`,
        'Los documentos están almacenados en el bucket privado de Supabase; no se adjuntan a este correo.',
      ].join('\n')
      const mailResponse = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: fromEmail, to: [notifyEmail], subject: `Nueva solicitud ${applicationCode} — PRÉSTAMOS FLASH`, text: mailText }),
      })
      emailSent = mailResponse.ok
    }
    return json({ ok: true, application_code: applicationCode, email_notification_sent: emailSent }, 201, cors)
  } catch (error) {
    if (supabase && uploadedPaths.length) {
      try { await supabase.storage.from('solicitudes-privadas').remove(uploadedPaths) } catch { /* cleanup best-effort */ }
    }
    console.error('Error al registrar solicitud:', error instanceof Error ? error.message : 'Error desconocido')
    return json({ error: 'No fue posible guardar la solicitud. Revisa los datos e inténtalo nuevamente.' }, 500, cors)
  }
})
