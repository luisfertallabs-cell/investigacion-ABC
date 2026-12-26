# SARA: Sistema de Aprendizaje para Residentes del ABC

**SARA** (Sistema de Aprendizaje para Residentes del ABC) es la plataforma para residentes de cirugía del Centro Médico ABC, dividida en dos ventanas, Estudio e Investigación. Estudio: planes anuales por mes, fuentes en PDF o Word (libros completos), guías, tarjetas con repetición espaciada, presentaciones y exámenes con retroalimentación, todo con literatura actual. Investigación: bases de datos de pacientes por proyecto, proyectos propios por fases con colores, roles, fechas límite y documentos en Google Drive, agenda personal con pendientes entre compañeros, calendario compartido por grupo, asesor de investigación con IA, calendario de congresos, gestor de referencias en el estilo de cualquier revista y documentos de Google. Además: programas a los que se dan de alta los residentes, directorio con conexión en línea, mensajes directos, importación de roles de guardias y clases en PDF, un asistente disponible en todas las pantallas, un resumen semanal en lugar de avisos diarios y una papelera (Eliminados) que guarda 30 días todo lo que se borra para restaurarlo. La investigación es guiada: de una idea, la plataforma propone pregunta y diseño, arma una ruta día a día hasta la fecha de envío, muestra quién del equipo va al día y redacta mensajes de seguimiento listos para WhatsApp.

Contexto completo para agentes y desarrolladores en [AGENTS.md](AGENTS.md).

## Puesta en marcha

1. Crear un proyecto en Supabase.
2. En el SQL Editor de Supabase, ejecutar en orden los archivos de `supabase/migrations/`.
3. En Supabase, Authentication, URL Configuration, agregar la URL de GitHub Pages como Site URL y Redirect URL.
4. En GitHub, Settings, Secrets and variables, Actions, Repository secrets, crear `SUPABASE_URL` y `SUPABASE_ANON_KEY` (Supabase, Project Settings, API).
5. En GitHub, Settings, Pages, Source: **GitHub Actions**.
6. Hacer push a `main`.
7. Inteligencia artificial (asesor, asistente, redacción de documentos, notas clínicas, propuestas de ideas, Estudio y referencias): ver la sección siguiente.
8. Opcional: las carpetas y documentos de Google funcionan sin configurar nada. Solo si se quiere automatizar Drive, crear un Client ID de OAuth y guardarlo como secret `GOOGLE_CLIENT_ID` (ver AGENTS.md, sección Google Drive).
9. Registrarse en el sitio y promover al primer coordinador en el SQL Editor:

```sql
update public.profiles set role = 'coordinador'
where id = (select id from auth.users where email = 'correo@ejemplo.com');
```

## Inteligencia artificial con tu clave de Gemini

Todas las funciones de IA corren en Edge Functions de Supabase (`asesor`, `notas`, `guia`, `ia`), más `codigo` para autorizar administradores de programas. El workflow **Desplegar IA en Supabase** (`.github/workflows/supabase.yml`) toma la clave que guardas en GitHub, la pasa a Supabase como secret y despliega las cinco funciones. La clave nunca llega al navegador.

1. En aistudio.google.com, Get API key, crear una clave. El nivel gratuito tiene cuotas diarias y Google puede usar lo que se envía para mejorar sus productos; para datos clínicos conviene activar la facturación (nivel de pago) del proyecto de Google Cloud.
2. En supabase.com/dashboard/account/tokens, crear un Access token.
3. En GitHub, Settings, Secrets and variables, Actions, Repository secrets, crear:

| Secret | Valor |
| --- | --- |
| `GEMINI_API_KEY` | La clave de Gemini (empieza con `AIza`) |
| `SUPABASE_ACCESS_TOKEN` | El token de Supabase del paso 2 (empieza con `sbp_`) |
| `SUPABASE_URL` y `SUPABASE_ANON_KEY` | Los mismos del sitio; de la URL se obtiene el proyecto |
| `RESEND_API_KEY` | Clave de resend.com (API Keys), para mandar los códigos de administrador de programas |
| `OWNER_EMAIL` | Tu correo: ahí llegan los códigos para que decidas a quién autorizas |

4. En GitHub, Actions, **Desplegar IA en Supabase**, Run workflow. También corre solo cada vez que cambia `supabase/functions` en `main`. Al final comprueba que la clave es válida y que las cinco funciones responden.
5. Para cambiar de clave, actualiza el secret y vuelve a correr el workflow.

Sin GitHub: en Supabase, Edge Functions, Secrets, crear `GEMINI_API_KEY`, y en cada función (Edge Functions, la función, Code) pegar su `index.ts` de `supabase/functions` y desplegar.

Opcional: en la pestaña Variables (no Secrets) se pueden fijar `ADVISOR_MODEL`, `NOTES_MODEL`, `GUIDE_MODEL`, `IA_MODEL`, `IA_FAST_MODEL` (por omisión `gemini-3.8-flash`; un valor viejo que empiece con `claude` se ignora) y los límites diarios por usuario `ADVISOR_DAILY_LIMIT` (60), `NOTES_DAILY_LIMIT` (80), `GUIDE_DAILY_LIMIT` (20) e `IA_DAILY_LIMIT` (150), y `IA_TIMEOUT_SECONDS` (140: Supabase corta cada llamada a los 150 s en el plan Free; con un plan de pago, que permite 400 s, se puede subir a 380).

### Migraciones desde GitHub (opcional)

En lugar de pegar cada archivo en el SQL Editor, el mismo workflow puede aplicar las migraciones pendientes:

1. En Supabase, botón Connect, **Session pooler**, copiar la cadena de conexión, sustituir `[YOUR-PASSWORD]` por la contraseña de la base y guardarla como secret `SUPABASE_DB_URL`.
2. Run workflow con la casilla **migraciones** marcada.
3. Solo la primera vez, si ya corriste migraciones a mano, escribe en **ya_aplicadas_hasta** la versión de la última que corriste (por ejemplo `20261218000001`, el número al inicio del archivo) para que no se repitan.

## Desarrollo

```bash
npm install
cp .env.example .env.local
npm run dev
```
