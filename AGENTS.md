# Investigación ABC: contexto para agentes

Plataforma web para residentes de cirugía del Centro Médico ABC (hospital privado, México). Sirve para construir bases de datos de pacientes con variables definidas por coordinación, dar seguimiento a proyectos de investigación por fases, con roles, autoría y fechas límite, llevar una agenda personal y un calendario compartido por grupo, discutir investigación con un asesor de IA (Claude) y consultar congresos de cirugía general y especialidades quirúrgicas.

Lee este documento completo antes de modificar el proyecto.

## 1. Objetivo y usuarios

| Rol | Qué hace |
| --- | --- |
| Residente | Se registra, define especialidad y subespecialidad, crea sus propios proyectos (y los administra como investigador principal), acepta invitaciones o solicita unirse a proyectos abiertos, captura pacientes, marca tareas como hechas, escribe en los mensajes del proyecto, usa agenda, calendario de sus grupos y asesor, consulta congresos y activa subespecialidades. |
| Coordinador | Todo lo anterior, más administrar cualquier proyecto: editarlo, cambiar su fase, definir variables, generar el plan de trabajo, invitar residentes, asignar roles y orden de autoría, agregar coautores externos, aceptar solicitudes, administrar congresos, crear grupos, publicar eventos para todos y asignar roles de usuario. |

Quien crea un proyecto lo administra (`can_manage(project)`: coordinador o `projects.created_by`): edita datos, color y fase, plan, variables, equipo, coautores y documentos. Al crearlo queda como integrante aceptado con rol "Investigador principal" y orden de autoría 1 (salvo si es coordinador). En el frontend se usa `canManage(project, uid, isCoordinator)` de `src/lib/data.ts`.

Todo usuario nuevo es `residente`. El rol solo lo cambia un coordinador (pantalla Equipo) o el SQL Editor de Supabase.

## 2. Principios de diseño (obligatorios)

1. Sencillo, formal, minimalista. Solo el texto absolutamente necesario.
2. En textos visibles de la interfaz **no usar** viñetas o puntos medios, guiones largos (U+2014), guiones cortos (U+2013) ni guiones como separadores. Para separar datos usar comas o el conector "al" en rangos de fechas (`12 al 15 jun 2027`).
3. Español de México. Fechas con `toLocaleDateString('es-MX')`.
4. Transiciones suaves y relajantes: curva `--ease` (`cubic-bezier(0.22, 0.61, 0.36, 1)`), duraciones de 0.35 a 0.6 s, animación `rise` al cambiar de página, `stagger` en listas. Respetar `prefers-reduced-motion`.
5. Paleta tomada del logo: azul `#0072CE`, profundo `#0B4F8A`. Tipografías: Libre Caslon Text (títulos `h1`, evoca el logotipo) e Inter (interfaz).
6. Estados de urgencia por color: vencido (rojo), 7 días o menos (ámbar), resto neutro.
7. Escritorio con barra lateral; móvil con barra inferior flotante de 5 pestañas (Inicio, Agenda, Proyectos, Asesor, Congresos). Tareas, Equipo y Perfil van en la barra superior móvil.
8. Nunca pedir ni guardar nombre o expediente del paciente: solo **folio** (LFPDPPP). Aplica también a la agenda (notas de evolución: folio o cama) y al asesor.

## 3. Stack

| Capa | Tecnología |
| --- | --- |
| Frontend | Node 22, React 18, TypeScript estricto, Vite 5, React Router 6 (`HashRouter`) |
| Estilos | CSS propio en `src/styles.css` con variables, sin framework |
| Backend | Supabase (Postgres, Auth con correo y contraseña, RLS, Realtime para mensajes) vía `@supabase/supabase-js` |
| Asesor IA | Edge Function `supabase/functions/asesor` (Deno) con `@anthropic-ai/sdk`, modelo `claude-opus-5-5`, búsqueda web y respuesta en streaming SSE |
| Hosting | GitHub Pages con GitHub Actions |

`HashRouter` y `base: './'` en Vite permiten servir el sitio en `https://usuario.github.io/repositorio/` sin configurar rutas ni 404.

Supabase Auth usa `flowType: 'pkce'`: los enlaces de correo regresan con `?code=` (query string) y no chocan con el hash del router. La URL de redirección es la raíz del sitio sin hash (`appUrl()` en `src/lib/supabase.ts`).

## 4. Estructura

```
index.html                     favicon, fuentes, raíz
public/                        logo.png, favicon.ico, favicon.png, apple-touch-icon.png, icon-512.png
src/main.tsx                   providers: HashRouter, AuthProvider, ToastProvider
src/App.tsx                    enrutamiento y guardas (config, sesión, perfil completo, rol)
src/styles.css                 sistema de diseño completo
src/lib/supabase.ts            cliente y appUrl()
src/lib/auth.tsx               sesión, perfil, catálogo de especialidades, recuperación de contraseña
src/lib/data.ts                consultas comunes y lógica de recomendación (matchesUser)
src/lib/directory.ts           directorio de personas vía RPC directory() con caché
src/lib/catalog.ts             etiquetas, catálogo de variables quirúrgicas, generador de plan
src/lib/format.ts              fechas, días restantes, urgencia, slug de variables
src/lib/types.ts               tipos de las tablas
src/lib/advisor.ts             cliente SSE de la Edge Function asesor
src/lib/stats.ts               tamaño de muestra (dos proporciones, dos medias, una proporción, casos y controles)
src/lib/google.ts              Google Drive en el navegador (Identity Services, alcance drive.file): carpeta, documentos, compartir
src/lib/templates.ts           plantillas de Google Docs prellenadas (protocolo, resumen, artículo, en blanco)
src/components/ui.tsx          Modal (en portal sobre body), Toast, Field, Segmented, Deadline, DateBox, Progress, Skeleton, Empty
src/components/Markdown.tsx    markdown seguro sin HTML para respuestas del asesor
src/components/GroupsPanel.tsx grupos y sus integrantes (pantalla Equipo)
src/components/agenda/         CalendarView (mes, capas y eventos de grupo)
src/components/advisor/        AdvisorChat (conversación con streaming), ResearchTools (calculadoras y guías)
src/components/Layout.tsx      barra lateral, barra móvil, contadores de pendientes
src/components/TaskItem.tsx    tarea con casilla, fecha, pasos desplegables
src/components/ProfileSteps.tsx pasos de datos personales y residencia (registro, onboarding, perfil)
src/components/project/        PlanTab, DataTab, VariablesTab, TeamTab (autores y roles), DocumentsTab, MessagesTab, AdvisorTab
src/pages/                     Login, Register, Recover, UpdatePassword, Onboarding, Setup,
                               Dashboard, Agenda, Advisor, Projects, ProjectDetail, ProjectEditor,
                               Tasks, Congresses, Profile, Team
supabase/migrations/           esquema, RLS y catálogos
supabase/functions/asesor/     Edge Function del asesor de investigación
.github/workflows/             deploy.yml (Pages)
```

## 5. Flujo de usuario

1. **Registro** en 3 pasos con barra de progreso: cuenta (correo, contraseña de 8 o más), sobre ti (nombre completo, género, fecha de nacimiento), residencia (especialidad, subespecialidad opcional, año R1 a R6). Los datos viajan en `options.data` de `signUp` y el trigger `handle_new_user` crea el perfil, así funciona aunque la confirmación por correo esté activa.
2. Si un perfil está incompleto se muestra **Onboarding** antes de entrar.
3. **Inicio**: saludo, tres métricas (tareas pendientes, proyectos, días para el siguiente envío), invitaciones con aceptar o rechazar, próximas 5 tareas y recomendaciones "Para ti" (congresos y proyectos abiertos de su área).
4. **Agenda**: pestañas Pendientes y Calendario.
   1. Pendientes personales por categoría (Investigación, Clase, Notas de evolución, Notas del día) con captura rápida para hoy, fecha y hora opcionales, notas y casilla para tacharlos. Agrupados en Vencidos, Hoy, Próximos y Sin fecha; los tachados se ocultan y pueden limpiarse. En Investigación también aparecen las etapas de proyecto asignadas.
   2. Calendario mensual con capas activables: eventos de grupo, pendientes propios, etapas de proyectos y congresos (fechas y cierre de envío). Los integrantes de un grupo publican eventos (clase, sesión, guardia, examen, reunión) en su calendario; solo coordinación publica para todos.
5. **Asesor**: conversaciones personales con un asesor de investigación (perfil de investigador con maestría y doctorado en ciencias médicas) con streaming y búsqueda de literatura; pestaña Herramientas con calculadoras de tamaño de muestra, guías EQUATOR y recursos.
6. **Proyectos**: botón Nuevo proyecto para todos; pestañas Mis proyectos, Disponibles (ordenados por afinidad) y Todos (coordinador). Cada tarjeta muestra estado, fase, avance del plan, la siguiente fecha y el color elegido.
7. **Detalle de proyecto**: introducción, congreso objetivo con fecha de envío, muestra meta y barra de 9 fases (Idea, Protocolo, Comité de ética, Recolección, Análisis, Redacción, Envío, Revisión por pares, Publicado) que quien administra cambia con un clic. Quien no participa ve aceptar o rechazar (invitación), retirar (solicitud) o "Me interesa" (proyecto abierto). Integrantes y quien administra ven pestañas:
   1. Plan: etapas con título, fecha límite, responsable, color y pasos a seguir (una línea por paso).
   2. Base de datos: captura por folio con formulario generado desde las variables, validación de obligatorios y tipos, búsqueda, avance contra muestra meta y exportación CSV (UTF 8 con BOM, compatible con Excel, SPSS, R).
   3. Variables: catálogo quirúrgico precargado (demografía, cirugía, desenlaces) y variables personalizadas; reordenables.
   4. Equipo y roles: autores ordenados por orden de autoría con su rol (sugerencias en `MEMBER_ROLES`), coautores externos sin cuenta, línea de autores copiable; quien administra invita (por omisión solo residentes de su mismo departamento, es decir su especialidad troncal, `departmentOf`; afines primero), acepta solicitudes y asigna roles.
   5. Documentos: carpeta del proyecto en Google Drive, nuevos documentos de Google Docs desde plantillas prellenadas con autores, diseño, variables y cronograma, y enlaces a cualquier archivo. Funciona sin configuración: usa la sesión de Google del navegador. Crear carpeta abre Drive y pide pegar el enlace (con botón para copiar los correos del equipo); Nuevo documento copia la plantilla con formato al portapapeles, abre `docs.google.com/document/create` con título y carpeta, y pide pegar el enlace. Si existe `VITE_GOOGLE_CLIENT_ID`, crea y comparte directamente con la API de Drive.
   6. Mensajes: conversación del equipo en tiempo real (Supabase Realtime).
   7. Asesor: discusiones con el asesor que conoce el proyecto (fase, plan, atrasos, variables, equipo); las ven todos los integrantes.
8. **Nuevo proyecto** (cualquier usuario): título, área, color y demás datos; al crear puede generar un plan de 7 etapas distribuido desde hoy hasta la fecha de envío (si eligió congreso, se toma su fecha límite). Después redirige a Variables.
9. **Tareas**: agrupadas en Vencidas, Esta semana, Próximas y Completadas; filtro por proyecto; el coordinador alterna Mías o Todas.
10. **Congresos**: Convocatorias abiertas (por fecha límite), Próximos y Pasados; filtro "Mi área"; etiqueta "Por confirmar" cuando la fuente no es oficial. Por omisión solo se muestran congresos generales y de especialidades troncales (cirugía general, urología, vascular, etc.); los de subespecialidad (colorrectal, bariátrica, mínima invasión, pared abdominal...) aparecen solo si el usuario los activa en "Subespecialidades" (`profiles.congress_subspecialties`, función `congressVisible`). El coordinador puede marcar "Ver todos" para administrarlos.
11. **Perfil**: editar datos y residencia (afecta recomendaciones), salir.
12. **Equipo** (coordinador): pestaña Personas (tabla con año, especialidad, género, edad y selector de rol) y pestaña Grupos y calendarios (crear grupos y elegir integrantes).

### Lógica de recomendación

`matchesUser(target, spec, sub)` en `src/lib/data.ts`: es afín si el área del elemento coincide con la especialidad o subespecialidad del usuario; si el usuario no tiene subespecialidad, también cualquier subespecialidad de su especialidad.

## 6. Base de datos

Migraciones en `supabase/migrations/` (orden por nombre):

1. `20261110000001_esquema_inicial.sql`: tipos, tablas, funciones, triggers, RLS.
2. `20261110000002_catalogos.sql`: especialidades, subespecialidades y congresos iniciales.
3. `20261210000001_agenda_grupos_asesor.sql`: agenda, grupos, calendario, fases, roles, coautores externos, mensajes, asesor y preferencias de congresos.
4. `20261210000002_congresos_2027.sql`: congresos 2027 de cirugía general, urología, vascular y subespecialidades.
5. `20261211000001_proyectos_propios_colores_documentos.sql`: `can_manage`, proyectos creados por cualquier usuario, colores, carpeta de Drive, `project_documents` y RPC `project_member_emails`.

### Tablas

| Tabla | Propósito |
| --- | --- |
| `specialties` | Especialidades (`parent_id` nulo) y subespecialidades |
| `profiles` | 1 a 1 con `auth.users`: nombre, género, nacimiento, especialidad, subespecialidad, año, rol |
| `congresses` | Nombre, siglas, sociedad, área, sede, fechas, fecha límite de envío, URL, `confirmed` |
| `projects` | Título, introducción, diseño, área, congreso objetivo, muestra meta, estado |
| `project_members` | Relación usuario proyecto con estado `invitado`, `solicitado`, `aceptado`, `rechazado` |
| `project_variables` | Variables por proyecto: `key` (snake_case), etiqueta, tipo, opciones, unidad, obligatoria, posición |
| `project_tasks` | Plan: título, pasos (`description`, una línea por paso), fecha límite, responsable opcional, `done_at` |
| `records` | Pacientes: `folio` único por proyecto y `data jsonb` con llaves iguales a `project_variables.key` |
| `agenda_items` | Pendientes personales: categoría (`investigacion`, `clase`, `evolucion`, `dia`), fecha, hora, notas, `done_at` |
| `groups`, `group_members` | Grupos (generación, servicio) cuyos integrantes comparten calendario |
| `calendar_events` | Eventos de grupo (`group_id`) o para todos (`group_id` nulo): tipo, fecha, horario, lugar |
| `project_external_authors` | Coautores sin cuenta: nombre, adscripción, rol, orden de autoría |
| `project_messages` | Mensajes del equipo por proyecto |
| `advisor_threads`, `advisor_messages` | Conversaciones con el asesor, personales (`project_id` nulo) o de proyecto |
| `project_documents` | Documentos del proyecto: título, URL (https), tipo (`carpeta`, `documento`, `hoja`, `presentacion`, `pdf`, `enlace`), id de Google |

Columnas agregadas: `projects.phase` (enum de 9 fases), `project_members.role` y `author_order`, `profiles.congress_subspecialties`, `projects.color`, `projects.drive_folder_id`, `projects.drive_folder_url`, `project_tasks.color` (hexadecimal `#RRGGBB`; paleta `COLORS` en `catalog.ts`, sin rojo ni ámbar para no confundir con urgencia).

Tipos de variable: `texto`, `numero`, `entero`, `fecha`, `si_no`, `opcion`, `multiple`.

### Seguridad (RLS activo en todas las tablas)

Funciones `security definer`: `is_coordinator()`, `can_manage(project)` (coordinador o creador), `is_member(project)` (aceptado), `has_any_link(project)`, `is_group_member(group)`, `can_read_thread(thread)`.

| Tabla | Lectura | Escritura |
| --- | --- | --- |
| `specialties` | anon y autenticados | coordinador |
| `profiles` | titular y coordinador (protege género y nacimiento) | titular o coordinador; trigger impide cambiar `role` salvo coordinador |
| `directory()` RPC | autenticados: solo id, nombre, especialidad, año, rol | no aplica |
| `congresses` | autenticados | coordinador |
| `projects` | coordinador, creador, proyectos abiertos, o vinculados | cualquier autenticado crea (`created_by` forzado); editar o borrar `can_manage`; solo coordinador reasigna |
| `project_members` | propio, coordinador o integrantes del proyecto | coordinador libre; `can_manage` invita (solo `invitado`), acepta o rechaza solicitudes, asigna rol y orden, quita; residente solo inserta `solicitado` en proyecto abierto y pasa su invitación a `aceptado` o `rechazado` |
| `project_variables` | coordinador, vinculados o proyecto abierto | `can_manage` |
| `project_tasks` | coordinador o integrante | `can_manage` crea, edita (incluido color), borra; integrante solo cambia `done_at` (trigger) |
| `records` | coordinador o integrante | integrante o coordinador; `created_by` forzado a `auth.uid()`; borrar autor o `can_manage` |
| `agenda_items` | solo el titular (ni coordinación) | solo el titular; `user_id` forzado |
| `groups`, `group_members` | coordinador o integrante del grupo | coordinador |
| `calendar_events` | todos si `group_id` nulo; si no, integrantes del grupo o coordinador | integrante del grupo o coordinador; para todos solo coordinador; editar o borrar autor o coordinador; `created_by` forzado |
| `project_external_authors` | coordinador o integrante | `can_manage` |
| `project_messages` | coordinador o integrante | coordinador o integrante (`user_id` forzado); borrar autor o `can_manage` |
| `advisor_threads` | titular; si es de proyecto, también integrantes y coordinador | titular; crear de proyecto solo con acceso |
| `advisor_messages` | quien puede leer el hilo (`can_read_thread`) | nadie desde el cliente; solo la Edge Function con service role |
| `project_documents` | integrante o `can_manage` | integrante o `can_manage` agrega (`created_by` forzado, solo https); editar o borrar autor o `can_manage` |
| `project_member_emails(p)` RPC | correos de integrantes aceptados, solo para integrantes o `can_manage` (para compartir la carpeta de Drive) | no aplica |

El trigger `guard_member_update` impide que un integrante cambie su propio `role` o `author_order` y que quien administra acepte una invitación en nombre de otro.

Los triggers permiten todo cuando `auth.uid()` es nulo (SQL Editor o service role), lo que hace posible promover al primer coordinador.

Las políticas se probaron en Postgres 16 con un esquema `auth` simulado: escalamiento de rol, autoaceptación, lectura cruzada de registros y suplantación de autor quedan bloqueados. Las de la migración de diciembre 2026 también: agenda ajena, eventos de grupos ajenos, publicar para todos sin ser coordinador, mensajes y asesor de proyectos ajenos, residente cambiando su rol y mensajes del asesor insertados desde el cliente. Las de proyectos propios (33 casos): creador forzado y agregado como investigador principal, integrante sin permiso de editar proyecto, tareas, color ni equipo, creador sin poder aceptar invitaciones ajenas ni reasignar el proyecto, documentos y correos invisibles para invitados pendientes y ajenos, URL no https rechazada, y coordinador que crea sin volverse autor.

### Agregar una migración

Crear `supabase/migrations/AAAAMMDDHHMMSS_descripcion.sql`, con RLS para toda tabla nueva, y ejecutarlo en el SQL Editor de Supabase. Las migraciones se aplican a mano y en orden; no hay workflow ni secrets para la base de datos.

## 7. Despliegue

### Secrets de GitHub Actions (Settings, Secrets and variables, Actions, Repository secrets)

Se necesitan dos; el tercero es opcional:

| Secret | Uso |
| --- | --- |
| `SUPABASE_URL` | Build del frontend (`VITE_SUPABASE_URL`) |
| `SUPABASE_ANON_KEY` | Build del frontend (`VITE_SUPABASE_ANON_KEY`); es pública por diseño, la protección es RLS |
| `GOOGLE_CLIENT_ID` | Opcional, solo para automatizar Drive. Build del frontend (`VITE_GOOGLE_CLIENT_ID`); Client ID de OAuth para Google Drive. Es público por diseño; no existe client secret en este flujo |

Nunca usar la `service_role` key en el frontend.

### Workflow

`deploy.yml`: en push a `main` o manual. `npm ci`, `npm run build` con los secrets, publica `dist` en Pages. Requiere Settings, Pages, Source: **GitHub Actions**.

Si faltan los secrets, el sitio muestra la pantalla `Setup` y escribe una advertencia en consola sin hacer peticiones. Si los secrets existen pero las migraciones no, muestra "Base de datos pendiente" y también advierte en consola (`warnSetup` en `src/lib/supabase.ts`).

No agregar el workflow de ejemplo de Jekyll que GitHub sugiere al activar Pages: publica el código fuente sin compilar (error 404 en `main.tsx`) y compite con `deploy.yml`.

### Asesor (Edge Function)

El asesor necesita desplegar `supabase/functions/asesor` y una clave de Anthropic. Sin ellos la app funciona y la pantalla Asesor muestra un aviso.

1. Supabase, Edge Functions, Secrets: crear `ANTHROPIC_API_KEY` (console.anthropic.com). Opcionales: `ADVISOR_MODEL` (por omisión `claude-opus-5-5`) y `ADVISOR_DAILY_LIMIT` (mensajes por usuario en 24 horas, por omisión 60).
2. Desplegar: `supabase functions deploy asesor --project-ref TU_REF` con la CLI de Supabase, o crear la función `asesor` en el editor de Edge Functions del dashboard y pegar `index.ts`. Dejar activa la verificación de JWT.

La función valida la sesión, lee o crea el hilo con el cliente del usuario (RLS decide el acceso), arma el contexto del proyecto, llama a Claude con pensamiento adaptativo, búsqueda web (`web_search_20260318`, hasta 5 por respuesta), respaldo automático ante rechazos (`fallbacks: "default"`) y caché del prompt de sistema, transmite la respuesta por SSE y guarda los mensajes con service role. Nunca exponer `ANTHROPIC_API_KEY` en el frontend.

### Google Drive (opcional)

No es necesario: la pestaña Documentos funciona sin esto. Configurarlo solo automatiza la creación y el reparto de permisos (sin copiar y pegar enlaces).

1. En console.cloud.google.com crear un proyecto y habilitar **Google Drive API**.
2. Pantalla de consentimiento de OAuth: tipo externo (o interno si el hospital usa Google Workspace), alcance `https://www.googleapis.com/auth/drive.file`. Es un alcance no sensible: la app solo ve los archivos que ella misma crea; no requiere verificación de Google.
3. Credenciales, Crear ID de cliente de OAuth, tipo Aplicación web. En Orígenes autorizados de JavaScript agregar `https://usuario.github.io` (y `http://localhost:5173` para desarrollo). No se necesitan URI de redirección.
4. Guardar el Client ID como secret `GOOGLE_CLIENT_ID` en GitHub y volver a desplegar.

Cada usuario autoriza con su propia cuenta de Google. La carpeta y los documentos viven en el Drive de quien los crea y se comparten como editor con los correos de los integrantes aceptados. Con `drive.file`, solo quien creó la carpeta puede crear documentos dentro de ella desde la app; si otro integrante crea un documento, se guarda en su propio Drive, se comparte con el equipo y queda listado en el proyecto. Los correos de los integrantes solo se envían a Google al compartir, por acción del usuario.

### Supabase Auth

En Authentication, URL Configuration: Site URL y Redirect URLs con la URL de GitHub Pages (ej. `https://usuario.github.io/investigacion-ABC/`).

## 8. Desarrollo local

```bash
npm install
cp .env.example .env.local   # completar URL y anon key
npm run dev
npm run build                 # typecheck y build
```

## 9. Pendientes sugeridos

1. Notificaciones por correo de invitaciones, tareas próximas y eventos de grupo (Edge Function con cron).
2. Validación de `records.data` contra `project_variables` en base de datos.
3. Bitácora de auditoría de cambios en registros.
4. Revisar fechas de congresos marcados "Por confirmar" (ASMBS, ASCRS, EHS, IFSO 2027; AMCG, SMU y SMACVE 2027 aún sin fechas) y agregar fechas límite de envío cuando se publiquen.
5. Permitir que el creador transfiera la administración del proyecto a otro integrante (hoy solo coordinación reasigna `created_by`).
6. Exportar el plan del proyecto a calendario (ICS).
