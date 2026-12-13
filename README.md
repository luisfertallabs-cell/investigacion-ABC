# Investigación ABC

Plataforma de investigación para residentes de cirugía del Centro Médico ABC: bases de datos de pacientes por proyecto, proyectos propios por fases con colores, roles, fechas límite y documentos en Google Drive, agenda personal con pendientes entre compañeros, expediente clínico con notas quirúrgicas acumulativas, calendario compartido por grupo, asesor de investigación con IA y calendario de congresos. La investigación es guiada: de una idea, la plataforma propone pregunta y diseño, arma una ruta día a día hasta la fecha de envío, muestra quién del equipo va al día y redacta mensajes de seguimiento listos para WhatsApp.

Contexto completo para agentes y desarrolladores en [AGENTS.md](AGENTS.md).

## Puesta en marcha

1. Crear un proyecto en Supabase.
2. En el SQL Editor de Supabase, ejecutar en orden los archivos de `supabase/migrations/`.
3. En Supabase, Authentication, URL Configuration, agregar la URL de GitHub Pages como Site URL y Redirect URL.
4. En GitHub, Settings, Secrets and variables, Actions, Repository secrets, crear `SUPABASE_URL` y `SUPABASE_ANON_KEY` (Supabase, Project Settings, API).
5. En GitHub, Settings, Pages, Source: **GitHub Actions**.
6. Hacer push a `main`.
7. Opcional, para el asesor: en Supabase, Edge Functions, Secrets, crear `ANTHROPIC_API_KEY` y desplegar `supabase/functions/asesor` (ver AGENTS.md, sección Asesor).
   Para las notas clínicas, desplegar también `supabase/functions/notas` (misma clave), y para la propuesta de ideas `supabase/functions/guia` (misma clave).
8. Opcional: las carpetas y documentos de Google funcionan sin configurar nada. Solo si se quiere automatizar Drive, crear un Client ID de OAuth y guardarlo como secret `GOOGLE_CLIENT_ID` (ver AGENTS.md, sección Google Drive).
9. Registrarse en el sitio y promover al primer coordinador en el SQL Editor:

```sql
update public.profiles set role = 'coordinador'
where id = (select id from auth.users where email = 'correo@ejemplo.com');
```

## Desarrollo

```bash
npm install
cp .env.example .env.local
npm run dev
```
