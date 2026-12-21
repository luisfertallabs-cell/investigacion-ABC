# SARA (Sistema de Aprendizaje para Residentes del ABC): contexto para agentes

**SARA** (Sistema de Aprendizaje para Residentes del ABC) es la plataforma web para residentes de cirugía del Centro Médico ABC (hospital privado, México), dividida en dos ventanas: **Estudio** (planes anuales, fuentes, guías, tarjetas con repetición espaciada, presentaciones y evaluaciones) e **Investigación** (proyectos, seguimiento, tareas, referencias, documentos y congresos). Lo general (inicio con resumen semanal, agenda, pacientes, comunidad con programas y mensajes, conversaciones con el asistente) está en ambas. Sirve para construir bases de datos de pacientes con variables definidas por coordinación, dar seguimiento a proyectos de investigación por fases, con roles, autoría y fechas límite, llevar una agenda personal y un calendario compartido por grupo, discutir investigación con un asesor de IA (Claude) y consultar congresos de cirugía general y especialidades quirúrgicas. Un asistente (Claude) está disponible en todas las pantallas con el contexto de lo que el usuario ve.

La investigación es guiada: de una idea, el asesor propone pregunta, diseño y riesgos; la plataforma arma una ruta por tipo de estudio, repartida día a día hasta la fecha de envío, enseña cómo hacer cada tarea, muestra qué integrante va al día y redacta mensajes de seguimiento para copiar o abrir en WhatsApp. Esta parte proviene de la fusión con otra plataforma de un compañero (plantillas por tipo de estudio, motor de recordatorios con tonos, plan semanal, Gantt, envíos a revistas, banco de ideas y plan de congresos).

Lee este documento completo antes de modificar el proyecto.

## 1. Objetivo y usuarios

| Rol | Qué hace |
| --- | --- |
| Residente | Se registra, define especialidad y subespecialidad, crea sus propios proyectos (y los administra como investigador principal), acepta invitaciones o solicita unirse a proyectos abiertos, captura pacientes, marca tareas como hechas, escribe en los mensajes del proyecto, usa agenda, calendario de sus grupos y asesor, consulta congresos y activa subespecialidades. |
| Administrador de programa | Integrante de un programa (por ejemplo "Investigación Cirugía General ABC 2027 a 2028") autorizado con un código de 6 dígitos que la Edge Function `codigo` manda por correo al dueño de la plataforma (o nombrado por coordinación); la lista de administradores es pública. Ve a los integrantes con su última conexión, su actividad y el registro de acciones, acepta solicitudes, ve la disponibilidad (rotaciones y vacaciones), sube el calendario de clases y lo reparte, comparte planes de estudio y documentos con el programa, e importa roles de guardias o clases para asignarlos a cada integrante. |
| Coordinador | Todo lo anterior, más administrar cualquier proyecto: editarlo, cambiar su fase, definir variables, generar el plan de trabajo, invitar residentes, asignar roles y orden de autoría, agregar coautores externos, aceptar solicitudes, administrar congresos, crear grupos, publicar eventos para todos y asignar roles de usuario. |

Quien crea un proyecto lo administra, igual que el **primer autor** (`can_manage(project)`: coordinador, `projects.created_by` o integrante aceptado con `author_order = 1`): edita datos, color y fase, plan, variables, equipo, coautores y documentos. Al crearlo queda como integrante aceptado con rol "Investigador principal" y orden de autoría 1 (salvo si es coordinador). Al crear el proyecto cada quien elige si es primer autor o coautor (si es coautor queda con orden 2 y debe nombrar al primer autor en Equipo). El primer autor invita, acepta, asigna roles, sube pendientes y quita coautores; solo coordinación o quien lo creó pueden borrar el proyecto. En el frontend se usa `canManage(project, uid, isCoordinator, membership)` de `src/lib/data.ts`.

Todo usuario nuevo es `residente`. El rol solo lo cambia un coordinador (pantalla Equipo) o el SQL Editor de Supabase.

## 2. Principios de diseño (obligatorios)

1. Sencillo, formal, sobrio y humano: aspecto de papel y tinta, no de "fachada de IA". Sin degradados, brillos, destellos ni iconos de chispa; sombras mínimas, esquinas redondeadas (18 px en tarjetas, 12 px en botones y campos, botones de acción en píldora), líneas finas. Solo el texto absolutamente necesario.
2. En textos visibles de la interfaz **no usar** viñetas o puntos medios, guiones largos (U+2014), guiones cortos (U+2013) ni guiones como separadores. Para separar datos usar comas o el conector "al" en rangos de fechas (`12 al 15 jun 2027`). Única excepción: el texto de una referencia bibliográfica formateada, donde APA, Harvard, Chicago e IEEE exigen guion corto en rangos de páginas (`src/lib/refs.ts`).
3. Español de México. Fechas con `toLocaleDateString('es-MX')`.
4. Transiciones suaves y relajantes: curva `--ease` (`cubic-bezier(0.22, 0.61, 0.36, 1)`), duraciones de 0.35 a 0.6 s, animación `rise` al cambiar de página, `stagger` en listas. Respetar `prefers-reduced-motion`.
5. Paleta del logotipo (tejón sobre coral): tinta marino `#1B2A4A`, azul de acciones `#1F3A66` (profundo `#152A4D`), coral `#D4704C` para etiquetas superiores (`.eyebrow`), selección activa, hoy y contadores, papel `#F4F0E8` de fondo y superficies `#FFFDF9`; barra lateral marino. Modo claro por omisión y modo oscuro (fondo negro, tarjetas grises `#1C1C1F`, azul `#5B8DEF`), según el sistema o lo que elija el usuario en Perfil, Apariencia (`src/lib/theme.ts`, `data-theme` en `<html>`). Nunca colores fijos en componentes: solo variables de `:root` y `:root[data-theme='dark']` en `src/styles.css`. Tipografías: EB Garamond (títulos, palabra SARA con espaciado amplio, guías, tarjetas, referencias) e Inter (interfaz). Logotipo en `public/sara.svg`; en la interfaz se dibuja en línea con `src/components/Badger.tsx` (orejas, cabeza y ojos separados): al hacer clic o tocarlo reacciona al azar (parpadeo, guiño, orejas, inclinación o salto), con el cursor levanta las orejas, en la entrada parpadea solo cada 6 a 12 s y con 5 clics rápidos se enoja como tejón de la miel (cejas fruncidas, ojos entrecerrados, orejas hacia atrás y sacudida); respeta `prefers-reduced-motion`. Sus colores son las variables `--sara-*`. La pestaña dice solo "SARA" (`index.html` y `public/manifest.webmanifest`); los íconos de 16, 32 y 48 px (`favicon.ico`, `favicon-16.png`, `favicon-32.png`) usan una versión con la cara más grande para que se lea.
6. Estados de urgencia por color: vencido (rojo), 7 días o menos (ámbar), resto neutro.
7. Escritorio con barra lateral marino: interruptor Estudio e Investigación, las secciones de la ventana elegida (Estudio: Plan de estudio, Repaso, Por sistemas, Fuentes; Investigación: Proyectos, Avisos, Seguimiento, Tareas, Lecturas, Referencias, Documentos, Congresos, Portafolio y Panel para administradores de programa y coordinación) y General (Inicio, Agenda, Comunidad, Mensajes, Conversaciones, Equipo para coordinación, Eliminados). Botón "Crear" (círculo azul con +, como la app) en la barra lateral y al centro de la barra móvil. Móvil con barra inferior flotante en píldora (vidrio) con Inicio, Agenda, Crear, Estudio, Investigación y Comunidad y una fila de secciones de la ventana actual; Conversaciones, Equipo y Perfil van en la barra superior. El módulo Pacientes (expediente y notas de evolución) está oculto por ahora, será otro pilar: sus datos y su código siguen, pero `/pacientes` redirige a Inicio y la agenda ya no ofrece la categoría Notas de evolución. Botón "Preguntar" flotante en todas las pantallas salvo Conversaciones, Pacientes y Mensajes.
8. Investigación, estudio, agenda, ideas y asistente: nunca pedir ni guardar nombre o expediente del paciente, solo **folio** (LFPDPPP). La única excepción es el módulo **Pacientes** (expediente clínico), que sí guarda nombre e ISH porque es documentación asistencial: solo lo ve quien registró al paciente y, si lo comparte, su grupo (coordinación no tiene acceso), y la Edge Function `notas` nunca envía nombre ni ISH al modelo (los sustituye si aparecen en el texto). El asistente flotante no aparece en Pacientes, su contexto global no incluye pacientes ni notas clínicas, y la bitácora `activity` tampoco.
9. Menos ruido: los avisos y recordatorios son semanales por omisión (`profiles.follow_frequency = 'semanal'`): Inicio muestra la semana completa y el seguimiento agrupado por persona; solo quien elige "Diario" en Perfil ve los avisos de hoy primero. Contadores en la navegación solo para avisos sin leer (Avisos) y mensajes sin leer. Los avisos de un proyecto se agrupan: varios movimientos del mismo tipo en 15 minutos se suman en uno ("agregó 5 pendientes"); solo invitaciones, asignaciones, autoría y coordinación salen además como aviso emergente.

## 3. Stack

| Capa | Tecnología |
| --- | --- |
| Frontend | Node 22, React 18, TypeScript estricto, Vite 5, React Router 6 (`HashRouter`) |
| Estilos | CSS propio en `src/styles.css` con variables, sin framework |
| Backend | Supabase (Postgres, Auth con correo y contraseña, RLS, Realtime para mensajes) vía `@supabase/supabase-js` |
| Lectura de archivos | `pdfjs-dist` (PDF, carga diferida con worker), `mammoth` (Word) y `jszip` (PowerPoint) en el navegador; los PDF escaneados y las fotos se transcriben con la Edge Function `ia` |
| Asesor IA | Edge Function `supabase/functions/asesor` (Deno) con `@anthropic-ai/sdk`, modelo `claude-opus-5-5`, búsqueda web y respuesta en streaming SSE |
| Hosting | GitHub Pages con GitHub Actions |

`HashRouter` y `base: './'` en Vite permiten servir el sitio en `https://usuario.github.io/repositorio/` sin configurar rutas ni 404.

Supabase Auth usa `flowType: 'pkce'`: los enlaces de correo regresan con `?code=` (query string) y no chocan con el hash del router. La URL de redirección es la raíz del sitio sin hash (`appUrl()` en `src/lib/supabase.ts`).

## 4. Estructura

```
index.html                     favicon, fuentes, raíz
public/                        logo.png, favicon.ico, favicon.png, apple-touch-icon.png, icon-512.png
src/main.tsx                   providers: HashRouter, AuthProvider, ToastProvider
src/App.tsx                    enrutamiento (páginas con carga diferida), guardas y providers de presencia y asistente
src/styles.css                 sistema de diseño completo
src/lib/supabase.ts            cliente y appUrl()
src/lib/auth.tsx               sesión, perfil, catálogo de especialidades, recuperación de contraseña
src/lib/data.ts                consultas comunes y lógica de recomendación (matchesUser)
src/lib/directory.ts           directorio de personas vía RPC directory() con caché
src/lib/catalog.ts             etiquetas, catálogo de variables quirúrgicas, generador de plan
src/lib/format.ts              fechas, días restantes, urgencia, slug de variables
src/lib/types.ts               tipos de las tablas
src/lib/advisor.ts             cliente SSE de las Edge Functions asesor y notas (streamFunction)
src/lib/roadmap.ts             rutas por tipo de estudio (STUDY_TYPES), guías "Cómo hacerlo" (GUIDE), buildRoadmap (reparto día a día), reschedule, hitos de congreso
src/lib/followup.ts            motor de seguimiento: computeFollowUp (tonos), mensajes tú y usted, waLink, weekPlan, compliance
src/lib/followupData.ts        carga de tareas, envíos, recordatorios y contactos; recordNudge
src/lib/stats.ts               tamaño de muestra (dos proporciones, dos medias, una proporción, casos y controles)
src/lib/google.ts              Google Drive en el navegador (Identity Services, alcance drive.file): carpeta, documentos, compartir
src/lib/templates.ts           plantillas de Google Docs prellenadas (protocolo, resumen, artículo, en blanco)
src/lib/ia.ts                  cliente de la Edge Function ia (acciones JSON) y fileToBase64
src/lib/study.ts               meses, readDocument (cualquier formato; fotos y PDF escaneados con OCR), uploadSource (fragmentos), saveTopics, generateCards, saveAIRefs
src/lib/extract.ts             extracción de texto de PDF, Word, PowerPoint, HTML y texto (ACCEPT); chunk en fragmentos de ~1500 caracteres
src/lib/srs.ts                 repetición espaciada SM 2 con 4 botones (Otra vez, Difícil, Bien, Fácil)
src/lib/progress.ts            avance del plan por tema (study_progress): loadProgress, setProgress, nextTopic, percent
src/lib/studyTime.tsx          StudyTimerProvider y useStudyTimer: temporizador de estudio (persiste en localStorage, guarda en study_sessions), meta diaria
src/lib/motivation.ts          racha, minutos de la semana y logros (loadMotivation)
src/lib/studySchedule.ts       studyItems: temas del plan repartidos en los días hábiles de su mes (agenda, calendario e Inicio); dueCards
src/lib/systems.ts             temas por aparatos y sistemas (SYSTEMS) con las subespecialidades afines; systemsFor
src/lib/refs.ts                referencias: estilos (Vancouver, AMA, APA, Harvard, Chicago, IEEE), revistas, formatRef, importación DOI (CrossRef), PMID y búsqueda (PubMed E-utilities), RIS y BibTeX
src/lib/presence.tsx           PresenceProvider (canal Realtime "presencia", touch_presence, people_status, mensajes sin leer), useRoom (quién ve un documento)
src/lib/programs.ts            usePrograms, isAdmin, isIn
src/lib/assistant.tsx          estado del asistente flotante (abrir con texto, tema de estudio abierto)
src/lib/notifications.tsx      NotificationsProvider (avisos en tiempo real, sin leer, marcar leídos), useProjectLive (recarga el proyecto cuando otro integrante mueve algo)
src/lib/collab.ts              SupabaseProvider: documento Yjs sincronizado por doc_updates (Realtime) y presencia con cursores por canal privado doc:<id>
src/components/ui.tsx          Modal (en portal sobre body), Toast, Field, Segmented, Deadline, DateBox, Progress, Skeleton, Empty
src/components/Markdown.tsx    markdown seguro sin HTML para respuestas del asesor
src/components/GroupsPanel.tsx grupos y sus integrantes (pantalla Equipo)
src/components/agenda/         CalendarView (mes, capas y eventos de grupo)
src/components/advisor/        AdvisorChat (conversación con streaming), ResearchTools (calculadoras y guías)
src/components/Badger.tsx      tejón animado (logotipo interactivo)
src/components/Rename.tsx      lápiz para cambiar el nombre de planes, temas, fuentes, evaluaciones, conversaciones, enlaces de documentos y programas (solo a quien puede editarlos)
src/components/Layout.tsx      barra lateral con interruptor Estudio e Investigación, barra móvil, fila de secciones
src/components/AssistantDrawer.tsx botón Preguntar y panel lateral del asistente con el contexto de la pantalla
src/components/ScheduleImport.tsx importar roles de guardias o clases (PDF, Word o texto) y asignarlos por persona
src/components/refs/           RefManager (gestor de referencias reutilizable en Referencias, proyectos y temas)
src/components/docs/           DocsList (documentos de la plataforma y plantillas), citations (nodos de cita y bibliografía que se numeran solos), exportDocx (Word)
src/components/study/          SlideDeck (visor de presentaciones con pantalla completa y esquema), VerifyBadge (estado de verificación de una fuente), Motivation (MotivationPanel, TimerPill, StudyThisButton)
src/components/program/        AdminAccess (pedir y canjear el código de administrador), Availability (rotaciones y vacaciones), ClassCalendar (clases del programa, subir calendario, reparto y publicación)
src/components/capture/        CaptureTools (dictado con el reconocimiento de voz del navegador en es-MX y foto o PDF transcrito con la acción ocr; appendText) y CreateSheet (botón Crear)
src/components/TaskItem.tsx    tarea con casilla, fecha, pasos desplegables
src/components/ProfileSteps.tsx pasos de datos personales y residencia (registro, onboarding, perfil)
src/lib/stages.ts              etapas de investigación (ruta completa y de reporte de caso): qué es, por qué, lista de verificación, plantillas, avance
src/lib/htmlDocx.ts            plantillas a Word (.docx)
src/components/project/        StagesTab (etapas y lista de verificación), Celebration (felicitación al equipo), PlanTab, FollowTab, DataTab, VariablesTab, TeamTab (autores y roles), SubmissionsTab, DocumentsTab, MessagesTab, AdvisorTab, Roadmap (selector de tipo, asignación por fase, vista previa, RoadmapModal)
src/components/followup/       FollowCard (mensaje con Copiar, WhatsApp y Ya le escribí), WeeklyCard, Gantt
src/components/congress/       Dates (DatesView: calendario de cierres, congresos y convocatorias; CallModal)
src/components/readings/       PdfViewer (PDF con pdfjs, páginas diferidas, avance por página, goTo), ReadingModal (asignar o editar una lectura y preparar el recorrido)
src/lib/readings.ts            lectura guiada: bucket `lecturas`, stateOf, uploadReadingPdf (texto por página), pdfUrl firmada, weekOf
src/components/IdeasPanel.tsx  banco de ideas; ProposalView.tsx muestra la propuesta del asesor
src/pages/                     Login, Register, Recover, UpdatePassword, Onboarding, Setup,
                               Dashboard, Agenda, Patients, PatientDetail, Advisor, Projects, ProjectDetail, ProjectWizard (nuevo),
                               ProjectEditor (editar), FollowUp, Tasks, Congresses, Profile, Team,
                               References, Documents, DocEditor (editor en tiempo real), Notices (avisos), Community, ProgramDetail, Messages, Trash (eliminados), Portfolio (portafolio), ResearchPanel (panel de investigación), Readings y ReadingView (lectura guiada)
src/pages/study/               StudyHome, PlanView, TopicView, Review, QuizView, Sources, Systems
supabase/migrations/           esquema, RLS y catálogos
supabase/functions/asesor/     Edge Function del asesor de investigación
supabase/functions/notas/      Edge Function que redacta notas clínicas con memoria acumulada del paciente
supabase/functions/guia/       Edge Function que convierte una idea en propuesta estructurada (JSON)
supabase/functions/ia/         Edge Function de Estudio, referencias, importación de roles y OCR (acciones JSON)
supabase/functions/codigo/     Edge Function que genera el código para administrar un programa y lo manda por correo (Resend) al dueño
.github/workflows/             deploy.yml (Pages)
```

## 5. Flujo de usuario

1. **Registro** en 3 pasos con barra de progreso: cuenta (correo, contraseña de 8 o más), sobre ti (nombre completo, género, fecha de nacimiento), residencia (especialidad, subespecialidad opcional, año R1 a R6) y, si hay programas con alta libre, el programa al que se da de alta (`program_id` en los metadatos; el trigger `join_program_on_signup` lo inscribe). Los datos viajan en `options.data` de `signUp` y el trigger `handle_new_user` crea el perfil, así funciona aunque la confirmación por correo esté activa.
2. Si un perfil está incompleto se muestra **Onboarding** antes de entrar.
2b. **Crear** (`CreateSheet`): se dicta, se toma una foto o PDF, o se escribe; la acción `capture` de `ia` lo ordena como pendiente de agenda (con fecha, hora y categoría deducidas), tarjetas de repaso (con tema del mes si corresponde), idea de investigación o apunte en un tema de estudio (se agrega a la guía del tema; solo quien edita el plan). Se revisa y corrige antes de guardar. Además, los campos principales (pendiente rápido y notas de agenda, eventos, mensajes de proyecto y directos, asesor y asistente, ideas, idea del nuevo proyecto, tarjetas a mano, guía del tema y el editor de documentos) tienen micrófono y cámara (`CaptureTools`). El dictado usa el reconocimiento de voz del navegador (Chrome, Edge y Safari; en Firefox no aparece el micrófono).
3. **Inicio** (resumen semanal): saludo, cuatro métricas (pendientes de la semana, atrasados, tarjetas por repasar, días para el siguiente envío), panel de motivación (minutos de hoy contra la meta diaria con temporizador, racha de días con estudio, repaso o avances de investigación, barras de los últimos 7 días y logros), invitaciones, "Tu semana" de lunes a domingo con clases, guardias, pendientes, temas de estudio del plan, eventos de grupo, tareas de proyecto y cierres de congreso, una línea de atrasados, "Estudio de este mes", "Seguimiento de la semana" (una línea por persona con cuántos pendientes tiene) y recomendaciones "Para ti".
4. **Agenda**: pestañas Pendientes y Calendario.
   1. "Importar guardias o clases": sube el rol en PDF, Word o texto; la Edge Function `ia` (acción `schedule`) extrae persona, fecha, horario y tipo; los nombres se empatan con las personas a las que puede asignar (él mismo y `teammates()`); se revisa en una tabla y se crean los pendientes de cada quien. El administrador de un programa lo hace desde el programa para todos sus integrantes.
   2. Pendientes personales por categoría (Investigación, Clase, Guardia, Notas de evolución, Notas del día) con captura rápida para hoy, fecha y hora opcionales, notas y casilla para tacharlos. Al crear uno se puede elegir "Para" un compañero (`teammates()`: quien comparte proyecto aceptado o grupo); le aparece con "De Nombre" en su agenda y calendario, y quien lo asignó lo ve en "Asignados a otros" (puede retirarlo mientras no esté hecho). Agrupados en Vencidos, Hoy, Próximos y Sin fecha; los tachados se ocultan y pueden limpiarse. En Investigación también aparecen las etapas de proyecto asignadas. Arriba, la sección Estudio muestra "Repasar N tarjetas" y los temas del plan con fecha hasta 3 días adelante (los del mes sin dominar); la casilla los marca como dominados.
   3. Calendario mensual con capas activables: eventos de grupo, pendientes propios, estudio (cada tema del plan con fecha sugerida, `studyItems`), etapas de proyectos y congresos (fechas y cierre de envío). Los integrantes de un grupo publican eventos (clase, sesión, guardia, examen, reunión) en su calendario; solo coordinación publica para todos.
5. **Pacientes** (expediente clínico, oculto por ahora): lista de hospitalizados y egresados con cama, nombre, ISH y día de estancia; alta de paciente con nombre, ISH, cama, edad, sexo, fecha de ingreso y diagnóstico; se puede compartir con un grupo propio.
   1. Nueva nota: tipo (Urgencias, Ingreso, Evolución, Operatoria), fecha, texto libre como se dictaría y hasta 6 imágenes (se reducen a 1568 px JPEG en el navegador y no se guardan). La Edge Function `notas` redacta con formato NOM 004, usa todas las notas previas del paciente como memoria acumulada (días de estancia y postoperatorios, antibióticos, tendencias, resumen acumulado de la estancia), arma la nota de ingreso a partir de las de urgencias, nunca inventa datos (pone [pendiente]) y cierra con "Sustento de la conducta" y "Referencias" con enlaces reales de su búsqueda web (guías WSES, SAGES, ERAS, Tokio, etc.).
   2. Notas en orden cronológico: copiar en texto plano con encabezado de identificación, editar o eliminar las propias.
   3. Expediente: vista imprimible (o PDF) con todas las notas en orden, nombre e ISH en cada una y quien la elaboró.
   4. Egreso y reingreso.
6. **Conversaciones** (`/asesor`) y **asistente flotante**: el botón Preguntar abre un panel con el asistente en cualquier pantalla; conoce la pantalla y, en Estudio, el tema abierto. En conversaciones personales recibe el contexto del usuario (proyectos, tareas y agenda de 14 días, planes y temas del mes, tarjetas pendientes, resultados recientes, mensajes sin leer) y puede usar dos herramientas: `crear_pendiente` (anota en la agenda) y `crear_tarjetas` (agrega tarjetas de repaso). Busca fragmentos de las fuentes de estudio del usuario. Historial completo en Conversaciones: conversaciones personales con un asesor de investigación (perfil de investigador con maestría y doctorado en ciencias médicas) con streaming y búsqueda de literatura; pestaña Herramientas con calculadoras de tamaño de muestra, Rutas de aprendizaje (cada tipo de estudio con sus fases, semanas típicas y el "Cómo hacerlo" de cada tarea), guías EQUATOR y recursos.
7. **Proyectos**: botón Nuevo proyecto para todos; pestañas Mis proyectos, Disponibles (ordenados por afinidad), Ideas y Todos (coordinador, con exportación CSV del portafolio). Cada tarjeta muestra estado, tipo de estudio, fase, avance del plan, la siguiente fecha, el color elegido y la etiqueta Bloqueado si tiene bloqueo.
   1. Banco de ideas (`IdeasPanel`): vistas Banco (todo lo publicado) y Mis ideas (propias y donde es coautor), con filtros por qué se comparte (Idea, Caso interesante, Pregunta clínica; `ideas.kind`), tema (colorrectal, HPB, vascular, trauma, pared, bariátrica, etc.; `ideas.topic`, lista `IDEA_TOPICS` en `catalog.ts`), tipo de estudio (caso clínico, serie de casos, retrospectivo, prospectivo, revisión; `ideas.study_kind`) y búsqueda. Al publicar se elige "Yo seré autor principal" o "Busco quien lo encabece" (queda como autor 2 y el lugar 1 libre). Cada tarjeta muestra la autoría numerada. Otros residentes piden "Me sumo como coautor" con un mensaje opcional; quien publicó acepta (toma el siguiente lugar), reordena con flechas, asigna rol, quita o deja libre el lugar 1 en Autores (`idea_members`, avisos de solicitud, aceptación y cambio de lugar). "Pedir propuesta" llama a la Edge Function `guia` (pregunta, diseño, tipo de estudio, factibilidad, riesgos, primeros pasos, qué aprender y tareas por fase). Solo quien publicó la convierte en proyecto: el asistente toma el tipo de estudio de la idea e invita a los coautores con su orden y rol, y quien la convierte conserva su lugar.
8. **Detalle de proyecto**: introducción, pregunta de investigación, bloqueo (en rojo), congreso objetivo, meta de envío (`target_date`), muestra meta y la ruta del proyecto con el avance del equipo (sin rankings ni comparaciones). Ruta completa de 10 etapas (Pregunta, Revisión de literatura, Diseño, Protocolo, Comité de ética e investigación, Recolección, Análisis, Redacción, Envío, Publicado o presentado) o ruta corta de reporte de caso (`study_type = 'rc'`: Caso, Consentimiento, Literatura, Redacción CARE, Envío, Publicado); catálogo en `src/lib/stages.ts`. Cada etapa de la ruta abre su guía. Quien no participa ve aceptar o rechazar (invitación), retirar (solicitud) o "Me interesa" (proyecto abierto). Integrantes y quien administra ven pestañas:
   0. Etapas (por omisión, `StagesTab`): por cada etapa qué es y por qué importa, lista de verificación que cualquier integrante marca (`project_checklist`, llave `etapa.punto`, con quién y cuándo), atajos a la pestaña que corresponde y plantillas en Word o para editar en SARA (protocolo, carta de consentimiento para participar o para publicar un caso, hoja de recolección con las variables y solo folio, artículo, resumen y carta al editor; `src/lib/templates.ts` y `src/lib/htmlDocx.ts`). Quien administra avanza a la siguiente etapa (aunque falten puntos) o mueve el proyecto a otra. Si el proyecto lleva `projects.stall_weeks` semanas sin movimiento (`last_activity_at`, que mueven tareas, marcas, registros, mensajes, envíos y documentos) aparece un aviso amable con el siguiente paso, y `remind_stalled_projects()` (pg_cron diario `sara_proyectos_detenidos`) avisa al equipo una vez por plazo. El plazo (1 a 12 semanas, 3 por omisión, o desactivado) se cambia en Editar.
   1. Plan: tareas agrupadas por fase (plegables) con filtros Hasta hoy, Esta semana, Pendientes y Todo, y "Solo mías". Cada tarea tiene inicio y fecha límite, responsable, color, pasos (una línea por paso) y "Cómo hacerlo" (guía con enlaces) más "Preguntar al asesor" (abre la pestaña Asesor con la pregunta escrita). Sugiere avanzar de fase cuando la actual está completa. Quien administra usa "Ruta guiada" para generar o regenerar la ruta (reemplazando pendientes si lo pide). Cualquier integrante crea tareas y las asigna a otro integrante; edita las que creó; quien administra edita todas.
   Arriba, la tarjeta "Avance en vivo" (`ProjectPulse`) muestra porcentaje, vencidas, de esta semana y los últimos movimientos del equipo; todo el detalle se recarga solo cuando otro integrante marca, crea o cambia algo (`useProjectLive`).
   2. Seguimiento: cumplimiento por integrante (hechas, a tiempo, vencidas, para hoy), "A quién escribirle hoy" con mensajes listos, plan de "Esta semana" por persona con su mensaje semanal, cronograma (Gantt) por fase con marcas por tarea (hecha, pendiente o vencida, en su fecha) y la línea de hoy, y "Reprogramar pendientes" (quien administra): redistribuye lo pendiente desde hoy hasta una nueva meta.
   3. Base de datos: captura por folio con formulario generado desde las variables, validación de obligatorios y tipos, búsqueda, avance contra muestra meta y exportación CSV (UTF 8 con BOM, compatible con Excel, SPSS, R).
   4. Variables: catálogo quirúrgico precargado (demografía, cirugía, desenlaces) y variables personalizadas; reordenables.
   5. Equipo y roles: autores ordenados por orden de autoría con su rol (sugerencias en `MEMBER_ROLES`), coautores externos sin cuenta, línea de autores copiable; quien administra invita (por omisión solo residentes de su mismo departamento, es decir su especialidad troncal, `departmentOf`; afines primero), acepta solicitudes y asigna roles. Coautores externos pueden tener celular para WhatsApp.
   6. Envíos: revistas (estado editorial con historial automático, fecha de envío, número de manuscrito, alternativas si rechazan, fecha esperada de respuesta) y congresos (formato Cartel, Oral o Video, fecha del evento). Alimentan los avisos de seguimiento.
   7. Documentos: documentos de la plataforma (ver Documentos) creados desde plantillas prellenadas; abajo, en "Enlaces de Google", la carpeta del proyecto en Google Drive, nuevos documentos de Google Docs desde plantillas prellenadas con autores, diseño, variables y cronograma, y enlaces a cualquier archivo. Funciona sin configuración: usa la sesión de Google del navegador. Crear carpeta abre Drive y pide pegar el enlace (con botón para copiar los correos del equipo); Nuevo documento copia la plantilla con formato al portapapeles, abre `docs.google.com/document/create` con título y carpeta, y pide pegar el enlace. Si existe `VITE_GOOGLE_CLIENT_ID`, crea y comparte directamente con la API de Drive.
   8. Mensajes: conversación del equipo en tiempo real (Supabase Realtime). "Pendiente" (o el botón junto a un mensaje) anota una tarea del proyecto con responsable y fecha y deja constancia en el chat.
   9. Asesor (asesora de investigación, `AdvisorTab`): guía y no escribe por el residente. Atajos para pregunta PICO y factibilidad en el ABC, tipo de estudio y diseño con su porqué, literatura real de PubMed, estadística, revistas y congresos (usa los de la plataforma) y "Revisar mi borrador" (sección y guía de reporte CARE, SCARE, STROBE, PROCESS, PRISMA o CONSORT, sugerida por tipo de estudio con `reportingFor`; responde con tabla de cumplimiento y las 3 correcciones principales, sin reescribir). Cada etapa tiene "Me atoré" (motivo y detalle) que abre una discusión nueva en esa etapa con su contexto (`stageContext` y los puntos marcados) y la envía sola. El historial se guarda por proyecto con etapa y origen (`advisor_threads.stage` y `kind`: Me atoré, Revisión, Literatura), filtrable por etapa; lo ven todos los integrantes. Conoce tipo de estudio, pregunta, fechas, bloqueo, etapa, resumen del plan con atrasos por persona, envíos, variables y equipo. Toda cita sale de las herramientas `buscar_pubmed` y `verificar_cita` (PubMed E-utilities y CrossRef) o de la búsqueda web, y al final de cada respuesta la función revisa cada PMID y DOI escrito y agrega "Verificación de citas" (marca las que no existen). `agregar_referencias` guarda artículos de PubMed en Referencias del proyecto si el equipo lo pide.
9. **Nuevo proyecto** (cualquier usuario, `ProjectWizard`): asistente de 5 pasos.
   1. Idea: título, descripción, área, color y "Pedir propuesta" al asesor (opcional). "Guardar como idea" la manda al banco.
   2. Diseño: tipo de estudio (9 rutas de `STUDY_TYPES`: revisión sistemática con o sin metaanálisis, reporte de caso, serie de casos, cohorte retrospectiva, prospectivo, tesis a artículo, base existente a artículo, otro) con sus fases.
   3. Meta: revista (fecha libre) o congreso (la meta es 3 días antes del cierre), fecha de inicio, incluir fines de semana y factibilidad (días hábiles disponibles contra días típicos: holgado, ajustado o muy apretado).
   4. Equipo: invitar (por omisión solo su departamento), asignar responsable por fase (persona, rotar o sin asignar) y marcar como abierto.
   5. Ruta: vista previa por fase y los primeros 10 días uno por uno. `buildRoadmap` reparte cada tarea en días hábiles proporcionales; las de 7 días o menos se dividen en filas diarias ("día k de n") y las largas en semanales ("semana k de n"), con meta de avance y guía.
   Al crear inserta el proyecto, invitaciones y tareas, y abre la pestaña Plan.
10. **Seguimiento** (`/seguimiento`): pestañas Hoy ("Lo tuyo" y "Tu equipo"), Semana y Cronograma de todos sus proyectos; el coordinador alterna Mis proyectos o Todos. `computeFollowUp` genera avisos con tono: escalar (vencida 7 días o más), pedir fecha (vencida), recordar (vence en 0 a 2 días), arrancar (inicia una tarea larga), avance (mitad de una tarea larga), destrabar (bloqueo), check in (proyectos llevados por otra persona, cada N semanas), registrar, urgente, editorial (8 semanas o más en revisión), reenviar, congreso, e hitos de congreso. Cada aviso trae un mensaje editable en tú o usted (usted por omisión para externos, coordinadores, Dr. o Dra. y residentes de año mayor), con Copiar, WhatsApp (`wa.me`, prefijo 52 para 10 dígitos; sin celular abre WhatsApp para elegir contacto) y "Ya le escribí", que lo registra en `project_nudges` y lo silencia 1 día (tonos fuertes) o 2. No hay envío automático.
11. **Referencias** (`/referencias`, pestaña Referencias de cada proyecto y de cada tema): agregar por DOI o PMID, buscar en PubMed, pegar en cualquier formato (RIS y BibTeX se leen localmente; lo demás lo interpreta la acción `ref_parse`), "Buscar recientes" (acción `refs_search`, guías y artículos clave verificados por búsqueda web) y captura manual. Estilos Vancouver, AMA, APA, Harvard, Chicago, IEEE y revistas comunes; "Otra revista" consulta sus instrucciones para autores (acción `ref_format`) y da formato a toda la lista. Reordenar (estilos numerados), copiar con formato (HTML y texto), exportar RIS y BibTeX. El estilo del proyecto se guarda en `projects.ref_style`.
12. **Documentos** (`/documentos`): pestaña "En la plataforma" (por omisión): documentos tipo Word que se editan aquí mismo entre varios y en tiempo real (`DocEditor`, TipTap con Yjs): cursores con nombre de quien escribe, títulos, formato, listas, alineación, tablas, enlaces, deshacer, importar Word (.docx), descargar Word, imprimir o guardar PDF. **Citar** inserta citas de las referencias del proyecto (o personales); antes de la primera pide el estilo (Vancouver, AMA, APA, Harvard, Chicago, IEEE o el de una revista) y la bibliografía al final se arma, ordena y renumera sola al citar, borrar o mover texto. **Redactar** (acción `draft`) escribe un borrador de la sección que se pida con los datos del proyecto y citando solo sus referencias (marca [pendiente] lo que falte). Pestaña "Enlaces de Google": todos los archivos de Google de sus proyectos (`project_documents`) y de sus programas o personales (`shared_docs`). Nuevo Documento, Hoja o Presentación abre Google en otra pestaña y pide pegar el enlace; visor integrado (edición o vista previa en iframe, con "Abrir en Google" como respaldo) que muestra quién lo está viendo en ese momento (`useRoom`).
13. **Tareas**: por omisión subdivididas por proyecto (sección plegable con color, avance, vencidas y de esta semana); la vista Por fecha las agrupa en Vencidas, Esta semana, Próximas y Completadas. Mías o Del equipo (Todas para coordinación).
14. **Avisos** (`/avisos`): invitaciones, solicitudes, aceptaciones, pendientes nuevos, asignados y hechos, cambios de fase, envíos, mensajes del proyecto, documentos nuevos, cambios de autoría y designaciones de coordinador de programa, agrupados por proyecto o programa y en tiempo real (tabla `notifications`, la llenan triggers).
15. **Congresos**: Calendario de fechas (`DatesView`: por mes, los próximos 12 meses de cierres de envío, congresos y convocatorias; también entran a la capa Congresos del calendario de la Agenda), Mi plan (congresos con estrella, siempre visibles aunque sean de subespecialidad, con hitos internos a 90, 30, 14, 3 y 0 días del cierre y decisión "¿Mandamos trabajo?"; los hitos de los próximos 7 días aparecen en Seguimiento), Convocatorias abiertas (por fecha límite), Próximos y Pasados; filtro "Mi área"; etiqueta "Por confirmar" cuando la fuente no es oficial. Por omisión solo se muestran congresos generales y de especialidades troncales (cirugía general, urología, vascular, etc.); los de subespecialidad (colorrectal, bariátrica, mínima invasión, pared abdominal...) aparecen solo si el usuario los activa en "Subespecialidades" (`profiles.congress_subspecialties`, función `congressVisible`). El coordinador puede marcar "Ver todos" para administrarlos. Cualquier administrador de programa agrega congresos (edita solo los suyos) y convocatorias (`research_calls`: convocatoria, beca, premio, concurso, curso u otro, con fecha límite) para todos o solo para un programa que administra; las de programa avisan a sus integrantes. En Convocatorias abiertas aparecen también becas, premios y concursos.
15b. **Portafolio** (`/portafolio`, también desde Perfil): se llena solo con lo logrado: Publicaciones (envíos a revista aceptados o publicados), Presentaciones en congresos (aceptadas o presentadas, con formato), Trabajos en curso (etapa y rol), Clases impartidas (`program_classes` ya pasadas que presentó) y Premios, cursos y otros; además se agregan a mano publicaciones, capítulos y demás de antes de SARA (`portfolio_items`). Autores en orden con su nombre en negritas. Copiar con formato, Word y PDF (imprimir). Sin rankings ni comparaciones. Cuando un envío pasa a Aceptado, Publicado o Presentado, todo el equipo recibe un aviso de logro, y al abrir el proyecto después de un avance de etapa o un logro aparece "Logro del equipo" (`Celebration`, recuerda lo visto en `localStorage`) con "Felicitar al equipo", que deja un mensaje en el chat del proyecto.
15c. **Panel de investigación** (`/panel-investigacion`, solo administradores de programa y coordinación; elige programa): Proyectos (RPC `research_overview`: proyectos donde participa algún integrante de sus programas, o todos para coordinación; métricas en curso, sin movimiento, con bloqueo y publicados; conteo por etapa; filtros Sin movimiento, Con bloqueo y Con tareas vencidas; cada proyecto con equipo, etapa, último movimiento, tareas, registros, último envío y meta; nunca datos de pacientes ni rankings). "Preguntar cómo va" (RPC `nudge_project`) manda un aviso editable a todo el equipo, uno por semana como máximo. Plantillas (`research_templates`: formatos del hospital o del programa como enlace https, por etapa; aparecen en la pestaña Etapas del proyecto junto a las de SARA para los integrantes del programa o para todos). Fechas y convocatorias (el calendario de fechas con alta de convocatorias y acceso a congresos).
15d. **Lectura guiada** (`/lecturas`): el administrador de un programa asigna la lectura de la semana: PDF (se guarda en Storage, bucket privado `lecturas`, y su texto por página en `reading_pages`) o DOI o PMID con enlace, fecha límite y nota opcional. "Preparar" (acción `reading_prepare` de `ia`) propone diseño, preguntas de comprensión, lectura crítica paso a paso y aplicación clínica con su página; el admin las revisa, quita las que no quiera y publica (aviso `lectura` a los integrantes). El residente lee dentro de SARA con barra de avance (sin resumen previo); "Marcar como leída" se activa al llegar cerca del final. Después se abren Comprensión (opción múltiple con explicación y página), Lectura crítica (escribe su respuesta y luego la compara con la guía), Aplicación clínica y Puntos clave (3 a 5, obligatorios para terminar). Pestaña Dudas: chat (acción `reading_ask`) que responde citando página y sección, sin resolver las preguntas. El admin ve en Avance del grupo quién no ha abierto, va leyendo, leyó o completó, sus puntos clave, y las dudas agrupadas por página sin nombres (`reading_doubts_summary`). Pestañas Para leer, Archivo (búsqueda en el texto, `search_readings`, por semana) y Asignadas. Tono motivador, sin competencia ni rankings.
16. **Perfil**: editar datos, residencia (afecta recomendaciones), celular (solo lo ven sus compañeros de proyecto, para WhatsApp), frecuencia de seguimiento (Semanal o Diario), salir.
17. **Estudio** (`/estudio`): panel de motivación (el mismo de Inicio), métricas (tarjetas para hoy, temas del mes, fuentes), temas de este mes y planes. "Nuevo plan": título, periodo, compartir con un programa que administra, y el programa académico pegado o subido (uno o varios archivos: PDF con texto o escaneado, Word, PowerPoint, texto, HTML o fotos); "Proponer temas" (acción `plan`) reparte temas y subtemas por mes; se revisa y se guarda. Cada plan muestra su avance (temas dominados de los principales) y "Continuar" lleva al siguiente tema: el primero sin dominar, empezando por los atrasados de meses anteriores (`nextTopic`).
   1. Plan (`/estudio/plan/:id`): meses con sus temas (el actual resaltado), agregar temas (quien edita: titular o admin del programa) y "Examen del mes" (20 de opción múltiple y 3 abiertas de los temas del mes) para consolidar; lista de evaluaciones.
   2. Tema (`/estudio/tema/:id`): pestañas Guía (acción `guide`: guía con puntos clave y perlas basada en sus fuentes y en guías internacionales y artículos recientes buscados en la web; se guarda en el tema y sus referencias en Referencias), Tarjetas (crear con IA o a mano; personales), Presentación (acción `slides`; visor con teclado, pantalla completa, notas y "Copiar esquema" para Google Slides), Práctica (cuestionario con opción múltiple y abiertas; cada pregunta y cada corrección muestran la fuente que la sustenta, tomada de las fuentes del usuario o de las referencias del tema, sin inventar páginas ni años), Fuentes del tema y Referencias.
   3. Repaso (`/estudio/repaso?plan=&modo=`): separado por plan (Todos, cada plan con sus tarjetas pendientes, Sin plan) y con tres modalidades: Tarjetas (SM 2, espacio muestra la respuesta y 1 a 4 califican; la fallada vuelve al final), Escribir respuesta (se escribe antes de ver la respuesta y se compara) y Cuestionario (10 preguntas de opción múltiple tomadas de las evaluaciones del plan, con explicación y fuente al responder; si no hay, crea una práctica con IA de los temas del mes o del siguiente tema). Cada calificación de tarjeta se guarda en `study_reviews`.
   En el plan y en cada tema, "Marcar dominado" guarda el avance en `study_progress`.
   4. Evaluación (`/estudio/evaluacion/:id`): opción múltiple calificada en el navegador con explicación; abiertas calificadas por la acción `grade` con retroalimentación y respuesta modelo; puntaje de 0 a 100 en `quiz_attempts` e historial de intentos.
   4a. Temporizador: en la barra lateral ("Hoy X de Y min", y el reloj cuando corre) y en la barra superior móvil; "Estudiar con temporizador" en cada tema lo asocia al tema. Sigue corriendo al cambiar de pantalla o recargar, se pausa y al terminar guarda los minutos en `study_sessions` (mínimo 1, máximo 4 horas por sesión). La meta diaria (`profiles.daily_goal_minutes`, 30 por omisión) se cambia en el panel.
   4b. Por sistemas (`/estudio/sistemas`): temas sugeridos por aparatos y sistemas (cuello, mama, esófago, estómago, intestino, colon, hígado, vía biliar, páncreas, pared abdominal, trauma, etc.), con los afines a la subespecialidad que el usuario quiere primero (por omisión la de su perfil; se cambia en la misma página). "Estudiar" agrega el tema al plan personal "Temas por sistemas" en el mes actual y lo abre.
   5. Fuentes (`/estudio/fuentes`): al subir se elige el plan ("Subir para"); una fuente de un plan solo se usa al generar material de ese plan (`search_chunks` con plan ya no mezcla las fuentes personales sin plan, y prioriza las del tema). Toda fuente nueva se verifica con la acción `verify_source` (búsqueda web: que la obra exista, su edición, que el contenido concuerde con la evidencia vigente y para qué temas sirve): Verificada, Con observaciones o Dudosa; las dudosas nunca se usan para generar material. Subir PDF (libros completos), Word o texto; el texto se extrae en el navegador y se guarda en fragmentos buscables (`study_chunks`, búsqueda en español con `search_chunks`); los PDF escaneados de hasta 16 MB se transcriben con la acción `ocr`. Buscar en el texto, preguntar sobre un fragmento y crear tarjetas por rango de páginas.
18. **Comunidad** (`/comunidad`): Programas (crear, darse de alta o solicitar, salir) y Personas (todos los registrados, en línea primero, con "Escribir" para quienes son contactos).
   Cada tarjeta de programa muestra quién lo administra (RPC pública `program_admins`). Al darse de alta, a R3 y R4 se les pregunta si quieren dar clases (`program_members.wants_classes`); en el registro también.
   1. Programa (`/comunidad/:id`), pestañas Integrantes, Clases, Disponibilidad y Registro (admins). **Administrar** requiere código: "Solicitar código" llama a la Edge Function `codigo`, que guarda solo la huella `sha256(código || id)` en `admin_requests` y manda el código por correo (Resend) a `OWNER_EMAIL`; si el dueño autoriza, entrega el código y la persona lo escribe en "Tengo el código" (RPC `redeem_admin_code`: 72 horas, 5 intentos, 3 solicitudes al día). Se avisa a todos ("X ahora administra"). Nadie se autodesigna y un admin no nombra admins (solo coordinación); un admin sí quita administración, acepta, quita integrantes y deja de administrar. Quien crea un programa entra como integrante. Los admins abren "Ver actividad" de cada alumno (90 días) y el **Registro** de acciones de todos (90 días, filtro por persona y tipo, incluye minutos de estudio), fijan la duración del programa (`programs.duration_years`, 4 por omisión) e importan guardias o clases. Además: integrantes con punto de conexión, solicitudes, escribir, plan de estudio y documentos del programa.
   2. Disponibilidad (`program_availability`): cada integrante registra rotaciones fuera, vacaciones o "Estaré todo el mes"; se le pide la del mes siguiente mientras falte. El admin ve una tabla por mes con todos (los que faltan en ámbar) y puede registrar por otros.
   3. Clases (`program_classes`): el admin sube el calendario con los médicos (PDF, Word o texto; acción `classes` de `ia`) o agrega clases a mano. SARA propone quién presenta (`distributeClasses` en `src/lib/programs.ts`): R1 y R2 por partes iguales, R3 y R4 solo si quieren, nunca a quien tiene rotación o vacaciones ese día y evitando días seguidos; se revisa y se publica. A quien presenta le aparece "Presentar clase" en su agenda con aviso (trigger `sync_class_agenda`, `agenda_items.program_class_id`); "Repartir pendientes" asigna las que no tienen presentador. Todos ven las clases del mes y "Te toca presentar".
   4. Cambio de año: `march_rollover()` sube un año a cada residente inscrito en un programa el 1 de marzo (pg_cron `sara_cambio_de_anio`, si está disponible) y marca egresado (`graduated_at`) a quien ya cursó los años del programa; una vez por año (`profiles.rolled_year`).
   2. Mensajes (`/mensajes`): conversaciones directas en tiempo real con leído, solo entre contactos (`can_message`: comparten proyecto, grupo o programa, administran al otro, o el otro es coordinación).
19. **Equipo** (coordinador): pestaña Personas (tabla con año, especialidad, género, edad y selector de rol) y pestaña Grupos y calendarios (crear grupos y elegir integrantes).
20. **Eliminados** (`/eliminados`, en General y en Perfil): todo lo que el usuario borra (proyectos, tareas, registros, pendientes, documentos, referencias, planes, temas, tarjetas, evaluaciones, pacientes, notas, mensajes, ideas, eventos, programas, grupos, envíos, etc.) se guarda 30 días con lo que caía en cascada (un proyecto con sus tareas, integrantes, registros y documentos). Cada elemento muestra tipo, fecha y días restantes, con Restaurar (lo devuelve tal como estaba: mismos id, autores y fechas, sin avisos) y Eliminar definitivamente; Vaciar borra todo. Toda confirmación de borrado avisa que se puede restaurar. Solo quien eliminó ve y restaura lo suyo.

### Lógica de recomendación

`matchesUser(target, spec, sub)` en `src/lib/data.ts`: es afín si el área del elemento coincide con la especialidad o subespecialidad del usuario; si el usuario no tiene subespecialidad, también cualquier subespecialidad de su especialidad.

## 6. Base de datos

Migraciones en `supabase/migrations/` (orden por nombre):

1. `20261110000001_esquema_inicial.sql`: tipos, tablas, funciones, triggers, RLS.
2. `20261110000002_catalogos.sql`: especialidades, subespecialidades y congresos iniciales.
3. `20261210000001_agenda_grupos_asesor.sql`: agenda, grupos, calendario, fases, roles, coautores externos, mensajes, asesor y preferencias de congresos.
4. `20261210000002_congresos_2027.sql`: congresos 2027 de cirugía general, urología, vascular y subespecialidades.
5. `20261211000001_proyectos_propios_colores_documentos.sql`: `can_manage`, proyectos creados por cualquier usuario, colores, carpeta de Drive, `project_documents` y RPC `project_member_emails`.
6. `20261212000001_expediente_y_pendientes_compartidos.sql`: `patients`, `clinical_notes`, pendientes asignados entre compañeros (`agenda_items.assigned_by`, `shares_team`, `teammates`) y tareas creadas por integrantes (`project_tasks.created_by`).
7. `20261213000001_ruta_guiada_y_seguimiento.sql`: celulares (`profiles.phone`, `project_external_authors.phone`) y RPC `project_contacts`; ruta guiada en `projects` (`study_type`, `start_date`, `target_date`, `blocker`, `follow_up_weeks`, `question`) y en `project_tasks` (`phase`, `start_date`, `guide`); `project_nudges`, `submissions`, `ideas`, `congress_plans` y `ai_usage`.

8. `20261216000001_estudio_comunidad_referencias.sql`: presencia (`profiles.last_seen_at`, `touch_presence`, `people_status`), `profiles.follow_frequency`, categoría `guardia`, `programs` y `program_members` (con inscripción desde el registro), `direct_messages` (Realtime), `shared_docs`, Estudio (`study_plans`, `study_topics`, `study_sources`, `study_chunks` con `search_chunks`, `flashcards`, `study_reviews`, `quizzes`, `quiz_attempts`, `presentations`), `refs` y `projects.ref_style`, y la bitácora `activity` alimentada por triggers. Requiere la 6 y la 7 (avisa si faltan).
9. `20261217000001_lectura_planes_y_fuentes.sql`: las reglas de lectura de `study_plans` y `study_sources` revisan las columnas de la fila (antes una función buscaba la fila en la tabla y el `insert ... returning` de la app fallaba con "new row violates row-level security policy"); fuentes `pptx` e `imagen`.

10. `20261218000001_notificaciones_autoria_documentos.sql`: `can_manage` incluye al primer autor (borrar proyecto solo coordinación o creador); `notifications` con triggers en integrantes, tareas, fase, envíos, mensajes del proyecto, documentos y programas (agrupación de 15 minutos, el cliente solo marca leído o borra); `programs.self_coordinator`, `program_members.designated_at` y `designated_by` (autodesignarse coordinador con aviso público); `docs` y `doc_updates` (documentos en tiempo real), `compact_doc`, `can_read_doc`, políticas de `realtime.messages` para canales `doc:<id>`, y tablas nuevas en la publicación de Realtime. Requiere la 8.

11. `20261219000001_papelera.sql`: papelera. `trash` (lote = transacción, fila en jsonb, `head` para lo que borró el usuario y dependientes para la cascada, medido con `pg_trigger_depth()` en un trigger `before delete` llamado `zz_trash` en cada tabla de contenido; historial, fragmentos y cambios de documentos solo se guardan en cascada), `trash_list()` (lotes propios de 30 días, borra los vencidos), `trash_restore(b)` (reinserta en orden padre a hijo con reintentos por llave foránea, sin usuario en la sesión para conservar autores y con la bandera `sara.restaurando`, que apaga `notify`, `log_activity`, `add_project_creator` y la validación de `guard_doc`) y `trash_purge(b)`. Requiere la 10.

12. `20261221000001_estudio_avance_y_fuentes_verificadas.sql`: `study_progress` (avance por tema, titular forzado y plan tomado del tema; a la papelera solo en cascada), columnas de verificación en `study_sources` (`verify_status` pendiente, verificada, parcial o dudosa; `verify_note`, `verify_meta`, `verified_at`) y `search_chunks` con `p_topic`, que con un plan usa solo las fuentes de ese plan o del tema y excluye las dudosas. Requiere la 8 y la 11.

13. `20261221000002_tiempo_de_estudio.sql`: `study_sessions` (minutos por sesión, día, plan o tema opcional; titular forzado, a la papelera), `profiles.daily_goal_minutes` y bitácora `activity` con el tipo `tiempo` (una línea por día con los minutos en `n`). Requiere la 8 y la 11.

14. `20261221000003_programas_admin_clases.sql`: `admin_requests` (huella del código, vigencia, intentos; la huella no se puede leer desde el cliente), `redeem_admin_code`, `program_admins` (lista pública), nueva `guard_program_member` (admin solo con código, coordinación o SQL Editor; se retira la autodesignación de `self_coordinator`, que queda sin uso), `after_program_insert` (quien crea entra como integrante), `programs.duration_years`, `program_members.wants_classes` y `graduated_at`, `program_availability`, `program_classes` con `sync_class_agenda`, `agenda_items.program_class_id`, `march_rollover()` con pg_cron y `profiles.rolled_year`. Requiere la 10 y la 11.

15. `20261222000001_etapas_investigacion.sql`: `projects.phase` y `project_tasks.phase` pasan del enum de 9 fases a texto con las 10 etapas más `caso` y `consentimiento` (migra proyectos, tareas y lo que está en la papelera; `stage_label`, `stage_from_phase`), `project_checklist` (lista de verificación, autor forzado, a la papelera solo en cascada, en Realtime), `projects.stall_weeks`, `last_activity_at` y `stall_notified_at` con los triggers `zz_touch_project`, `remind_stalled_projects()` con pg_cron y aviso de etapa con felicitación al publicar. Requiere la 10 y la 11.

16. `20261222000002_banco_de_ideas.sql`: `ideas.kind`, `topic` y `study_kind` (listas cerradas), `idea_members` (autores de la idea: `solicitado` o `aceptado`, orden único por idea, rol, mensaje; quien publica entra como autor 1 por trigger, también en ideas existentes), `is_idea_member`, lectura de ideas para sus coautores aunque se dejen de compartir, avisos `idea` (solicitud, aceptación, cambio de lugar, solicitud no aceptada; ninguno al borrar la idea completa), papelera en cascada y Realtime. Requiere la 7, la 10 y la 11.

17. `20261222000003_asesora_por_etapa.sql`: `advisor_threads.stage` (etapa de la discusión) y `kind` (`libre`, `atorado`, `revision`, `literatura`) para el historial por etapa. Requiere la 15. La función `asesor` funciona sin ella (crea el hilo sin esas columnas).

18. `20261222000004_portafolio_y_convocatorias.sql`: `is_any_program_admin()`; congresos que agregan los administradores de programa (`congresses.created_by` forzado, cada quien edita los suyos, coordinación todos); `research_calls` (convocatorias generales o de un programa, con aviso `convocatoria` a sus integrantes, a la papelera y en Realtime); `portfolio_items` (portafolio manual, solo su titular, a la papelera); `notify_submission` con aviso `logro` de felicitación al equipo al aceptarse, publicarse o presentarse. Requiere la 10, la 11 y la 14.

19. `20261222000005_panel_investigacion.sql`: `oversees_project(p, prog)` (coordinación o admin de un programa con algún integrante aceptado del proyecto), `research_overview(prog)` (resumen sin datos de pacientes), `nudge_project(p, msg)` con `projects.admin_nudged_at` (uno por semana) y `research_templates` (plantillas por etapa, generales o de programa, a la papelera). Requiere la 10, la 11, la 14 y la 15.

20. `20261222000006_lectura_guiada.sql`: `readings` (lectura de un programa: datos del artículo, PDF en Storage, fecha límite, estado `borrador` o `publicada`, preguntas, lectura crítica y aplicación en jsonb; aviso `lectura` al publicar), `reading_pages` (texto por página con índice en español), `reading_progress` (avance por residente que nunca retrocede; terminar exige marcarla leída y 3 a 5 puntos clave), `reading_doubts` (dudas privadas), `reading_doubts_summary(r)` (dudas sin nombres para admins), `search_readings(q)` y el bucket privado `lecturas` (solo PDF, 50 MB, ruta `<programa>/<lectura>.pdf`) con sus políticas. Todo a la papelera. Requiere la 10, la 11 y la 14.

Al agregar una tabla de contenido del usuario, agregarle el trigger `zz_trash` (ver la migración 11) para que vaya a la papelera.

Regla: una política de lectura nunca debe depender de volver a consultar la misma fila por su id, porque la app lee la fila recién insertada.

Las migraciones 5 en adelante se pueden ejecutar más de una vez sin error (`if not exists`, `drop ... if exists`). Mantener esa práctica.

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
| `advisor_threads`, `advisor_messages` | Conversaciones con el asesor, personales (`project_id` nulo) o de proyecto; las de proyecto guardan etapa (`stage`) y origen (`kind`) |
| `project_documents` | Documentos del proyecto: título, URL (https), tipo (`carpeta`, `documento`, `hoja`, `presentacion`, `pdf`, `enlace`), id de Google |
| `patients` | Expediente: titular, grupo con el que se comparte, nombre, ISH, cama, edad, sexo, ingreso, diagnóstico, estado (`activo`, `egresado`), egreso |
| `clinical_notes` | Notas por paciente: tipo (`urgencias`, `ingreso`, `evolucion`, `operatoria`), fecha, texto dictado, número de imágenes, nota en markdown, autor |
| `project_nudges` | Registro de "Ya le escribí": proyecto, destinatario (usuario o coautor externo), tono, quién y cuándo |
| `submissions` | Envíos del proyecto: `kind` (`revista`, `congreso`), destino, congreso, estado, fechas, número de manuscrito, alternativas, formato, URL, notas, `history` (jsonb automático) |
| `ideas` | Banco de ideas: titular, título, descripción, estado (`nueva`, `evaluando`, `convertida`, `descartada`), compartida, propuesta del asesor (jsonb), proyecto resultante |
| `congress_plans` | Congresos con estrella por usuario y decisión (`por_decidir`, `si`, `no`) |
| `ai_usage` | Bitácora de llamadas a Edge Functions para límite diario (`fn`; la función `ia` usa `ia:<acción>`) |
| `programs`, `program_members` | Programas (nombre, especialidad, periodo, alta libre o con aprobación) e inscripciones (`admin` o `integrante`, `aceptado` o `solicitado`) |
| `direct_messages` | Mensajes directos: remitente, destinatario, texto, `read_at` |
| `shared_docs` | Archivos de Google personales o de un programa: título, URL https, tipo |
| `study_plans`, `study_topics` | Planes de estudio (personales o compartidos con un programa) y temas por mes con subtemas (`parent_id`) y guía en markdown |
| `study_sources`, `study_chunks` | Fuentes subidas y su texto en fragmentos con página e índice de búsqueda en español (`tsv`) |
| `flashcards`, `study_reviews` | Tarjetas personales con estado SM 2 (`ease`, `interval_days`, `reps`, `lapses`, `due`) y bitácora de calificaciones |
| `quizzes`, `quiz_attempts` | Evaluaciones (`practica`, `mensual`, `final`; preguntas en jsonb; compartidas por quien edita el plan) e intentos con respuestas, retroalimentación y puntaje |
| `presentations` | Presentaciones por tema: diapositivas y fuentes citadas |
| `refs` | Referencias bibliográficas personales, de proyecto o de tema: tipo, autores (jsonb), revista, año, volumen, número, páginas, DOI, PMID, URL |
| `activity` | Actividad por usuario (tareas, registros, envíos, repasos agregados por día, evaluaciones, mensajes de proyecto); nunca notas clínicas |
| `notifications` | Avisos por usuario: tipo, actor, proyecto o programa, título, cuerpo, enlace, `n` (agrupados), `read_at` |
| `trash` | Papelera: lote (transacción), quien eliminó, fecha, tabla, si es lo que se borró o una dependencia, fila en jsonb; se vacía a los 30 días |
| `study_sessions` | Tiempo de estudio: titular, día, minutos, plan o tema, tipo (`estudio`, `repaso`, `investigacion`) |
| `study_progress` | Avance de estudio: titular, tema, plan, estado (`estudiando`, `dominado`) |
| `admin_requests` | Solicitudes para administrar un programa: programa, persona, huella del código, vencimiento, intentos, estado (`pendiente`, `aprobada`, `vencida`) |
| `program_availability` | Disponibilidad por integrante: tipo (`rotacion`, `vacaciones`, `disponible`, `otro`), del, al, sede, notas |
| `program_classes` | Clases del programa: fecha, horario, tema, médico, lugar, quién presenta |
| `project_checklist` | Lista de verificación por etapa: proyecto, punto (`etapa.punto`), quién y cuándo |
| `idea_members` | Autores de una idea del banco: idea, persona, estado (`solicitado`, `aceptado`), orden de autoría, rol, mensaje de la solicitud |
| `research_calls` | Convocatorias, becas, premios, concursos y cursos: título, tipo, organizador, fecha límite, fecha del evento, URL https, notas, programa opcional |
| `readings`, `reading_pages` | Lectura guiada por programa: artículo, PDF (`pdf_path` en el bucket `lecturas`), fecha límite, estado, preguntas, lectura crítica y aplicación; texto por página |
| `reading_progress`, `reading_doubts` | Avance de cada residente (página máxima, porcentaje, leída, respuestas, puntos clave, completada) y sus dudas con la respuesta y las páginas citadas |
| `research_templates` | Plantillas del hospital o del programa por etapa: título, enlace https, nota, programa opcional |
| `portfolio_items` | Portafolio manual: tipo (publicación, presentación, capítulo, premio, curso, otro), título, autores, revista o institución, año, DOI, URL |
| `docs`, `doc_updates` | Documentos de la plataforma (titular, proyecto o programa, título, tipo, estilo de referencias, HTML inicial, respaldo HTML, palabras) y sus cambios Yjs en base64 |

Columnas agregadas: `projects.phase` (etapa, texto con lista cerrada desde la migración 15), `project_members.role` y `author_order`, `profiles.congress_subspecialties`, `projects.color`, `projects.drive_folder_id`, `projects.drive_folder_url`, `project_tasks.color` (hexadecimal `#RRGGBB`; paleta `COLORS` en `catalog.ts`, sin rojo ni ámbar para no confundir con urgencia).

Tipos de variable: `texto`, `numero`, `entero`, `fecha`, `si_no`, `opcion`, `multiple`.

### Seguridad (RLS activo en todas las tablas)

Funciones `security definer`: `is_coordinator()`, `can_manage(project)` (coordinador o creador), `shares_team(user)`, `teammates()`, `can_access_patient(patient)`, `is_member(project)` (aceptado), `has_any_link(project)`, `is_group_member(group)`, `can_read_thread(thread)`.

| Tabla | Lectura | Escritura |
| --- | --- | --- |
| `specialties` | anon y autenticados | coordinador |
| `profiles` | titular y coordinador (protege género y nacimiento) | titular o coordinador; trigger impide cambiar `role` salvo coordinador |
| `directory()` RPC | autenticados: solo id, nombre, especialidad, año, rol | no aplica |
| `congresses` | autenticados | coordinador |
| `projects` | coordinador, creador, proyectos abiertos, o vinculados | cualquier autenticado crea (`created_by` forzado); editar o borrar `can_manage`; solo coordinador reasigna |
| `project_members` | propio, coordinador o integrantes del proyecto | coordinador libre; `can_manage` invita (solo `invitado`), acepta o rechaza solicitudes, asigna rol y orden, quita; residente solo inserta `solicitado` en proyecto abierto y pasa su invitación a `aceptado` o `rechazado` |
| `project_variables` | coordinador, vinculados o proyecto abierto | `can_manage` |
| `project_tasks` | coordinador o integrante | `can_manage` o integrante crea (`created_by` forzado); `can_manage` o su creador edita y borra; el resto solo cambia `done_at` (trigger) |
| `records` | coordinador o integrante | integrante o coordinador; `created_by` forzado a `auth.uid()`; borrar autor o `can_manage` |
| `agenda_items` | titular y quien lo asignó (ni coordinación) | titular, o compañero que comparte proyecto o grupo (`assigned_by` forzado); editar solo el titular; borrar titular, o quien asignó si no está hecho |
| `groups`, `group_members` | coordinador o integrante del grupo | coordinador |
| `calendar_events` | todos si `group_id` nulo; si no, integrantes del grupo o coordinador | integrante del grupo o coordinador; para todos solo coordinador; editar o borrar autor o coordinador; `created_by` forzado |
| `project_external_authors` | coordinador o integrante | `can_manage` |
| `project_messages` | coordinador o integrante | coordinador o integrante (`user_id` forzado); borrar autor o `can_manage` |
| `advisor_threads` | titular; si es de proyecto, también integrantes y coordinador | titular; crear de proyecto solo con acceso |
| `advisor_messages` | quien puede leer el hilo (`can_read_thread`) | nadie desde el cliente; solo la Edge Function con service role |
| `project_documents` | integrante o `can_manage` | integrante o `can_manage` agrega (`created_by` forzado, solo https); editar o borrar autor o `can_manage` |
| `patients` | titular, o integrantes del grupo con que se compartió; coordinación no | titular crea (forzado) y borra; con acceso actualiza datos; solo el titular cambia el grupo, y solo a uno al que pertenece |
| `clinical_notes` | con acceso al paciente | con acceso agrega (`created_by` forzado); editar el autor; borrar el autor o el titular del paciente |
| `project_contacts(p)` RPC | nombre, celular, año y rol de integrantes aceptados e invitados, solo para integrantes aceptados o `can_manage`; a los demás les devuelve vacío | no aplica |
| `project_nudges` | integrante o `can_manage` | integrante o `can_manage` agrega (`sent_by` y `sent_at` forzados); borrar solo quien lo envió |
| `submissions` | integrante o `can_manage` | integrante o `can_manage` crea y edita (`created_by` forzado, proyecto y autor inmutables, historial lo escribe el trigger, URL solo https); borrar `can_manage` o su autor |
| `ideas` | titular, compartidas, sus coautores o coordinador | titular crea y edita (`user_id` forzado); borrar titular o coordinador |
| `congress_plans` | titular | titular |
| `ai_usage` | titular | nadie desde el cliente; solo Edge Functions con service role |
| `programs` | autenticados; anónimos solo los de alta libre (para el registro) | cualquiera crea (`created_by` forzado, queda como admin); editar o borrar admins del programa o coordinación |
| `program_members` | propio, compañeros del mismo programa o admins | uno mismo se inscribe como integrante (`aceptado` si es libre, `solicitado` si no); el admin acepta, nombra admins y quita; cada quien puede salir |
| `people_status()` RPC | id y última conexión solo de contactos (`can_message`) o de quienes administra (`manages_user`) | no aplica |
| `agenda_items` (adición) | | además de compañeros, el admin de un programa puede asignar pendientes a sus integrantes |
| `direct_messages` | remitente o destinatario | inserta solo a un contacto (`can_message`, remitente forzado); el destinatario solo marca `read_at`; borra el remitente |
| `shared_docs` | titular o integrantes del programa | titular (forzado), URL solo https, programa solo si pertenece |
| `study_plans`, `study_topics`, `study_sources`, `study_chunks` | titular o integrantes del programa con que se compartió (`can_read_plan`, `can_read_topic`, `can_read_source`) | titular del plan o admin del programa (`can_edit_plan`); fuentes y fragmentos su titular |
| `search_chunks()` RPC | con permisos del invocador: solo fragmentos que puede leer; nunca de fuentes dudosas | no aplica |
| `study_progress` | titular o quien lo administra en un programa | titular (forzado) y solo en temas que puede leer |
| `study_sessions` | titular o quien lo administra en un programa | titular (forzado); borrar el titular; no se editan |
| `flashcards` | solo titular | solo titular |
| `study_reviews`, `quiz_attempts` | titular o quien lo administra en un programa (`manages_user`) | titular (forzado) |
| `quizzes`, `presentations` | propias, o compartidas si puede leer el plan o tema | titular; compartir solo si `can_edit_plan` |
| `refs` | titular, integrantes o quien administra el proyecto, o lectores del tema | lo mismo; quien edita el tema para referencias de tema |
| `activity` | titular o quien lo administra en un programa | nadie desde el cliente; solo triggers |
| `notifications` | solo el destinatario | nadie inserta desde el cliente (`notify` no es ejecutable por usuarios); el destinatario solo cambia `read_at` o borra |
| `docs` | titular, integrantes o quien administra el proyecto, integrantes del programa | crear en proyecto o programa propio (titular forzado); editar quien lo lee; titular, proyecto y programa inmutables; borrar titular, `can_manage` o admin del programa |
| `doc_updates`, `compact_doc()`, canal `doc:<id>` | quien puede leer el documento (`can_read_doc`) | lo mismo; autor forzado |
| `trash`, `trash_list()`, `trash_restore()`, `trash_purge()` | solo quien eliminó | nadie escribe desde el cliente; captura por trigger; restaurar y vaciar solo lotes propios |
| `program_members` (adición) | | llegar a admin solo con `redeem_admin_code` (código autorizado por el dueño) o coordinación; un admin no nombra admins; cada integrante cambia solo su `wants_classes` o deja de administrar |
| `admin_requests` | solo columnas sin huella, y solo las propias | nadie desde el cliente; la Edge Function `codigo` con service role; `redeem_admin_code` valida |
| `program_admins()` RPC | autenticados: programa, nombre y fecha de cada admin | no aplica |
| `program_availability` | titular o admins del programa | integrante registra lo suyo (titular forzado); el admin también por otros; editar y borrar titular o admin |
| `program_classes` | integrantes del programa | admins del programa; quien presenta debe ser integrante aceptado; su pendiente de agenda lo crea el trigger |
| `march_rollover()` | | cron, SQL Editor o coordinación |
| `project_checklist` | integrantes aceptados, `can_manage` o coordinación | integrante o `can_manage` marca (autor forzado) y desmarca; no se edita |
| `idea_members` | uno mismo, quien publicó la idea; los aceptados también quien puede leer la idea | cada quien solo pide unirse a ideas compartidas y abiertas (estado, orden y rol forzados a solicitud); quien publicó acepta, ordena, asigna rol y quita; cada coautor puede salir; quien publicó no sale ni se agrega |
| `remind_stalled_projects()` | | solo cron o SQL Editor |
| `congresses` (adición) | | además de coordinación, un admin de programa agrega (`created_by` forzado) y edita o borra solo los suyos |
| `research_calls` | las generales todos; las de programa sus integrantes y admins | generales cualquier admin de programa; de programa solo sus admins; editar y borrar quien la creó, admin del programa o coordinación |
| `portfolio_items` | solo titular | solo titular (forzado) |
| `research_overview()`, `nudge_project()` RPC | solo coordinación o admins de un programa con integrantes en el proyecto | el saludo, uno por semana por proyecto, como aviso al equipo |
| `research_templates` | las generales todos; las de programa sus integrantes y admins | generales cualquier admin de programa; de programa solo sus admins; editar y borrar quien la creó, admin del programa o coordinación |
| `readings`, `reading_pages` | admins del programa; integrantes solo las publicadas | admins del programa (`created_by` forzado) |
| `reading_progress` | titular o admin del programa de la lectura | titular (forzado), solo en lecturas publicadas que puede leer; no retrocede ni se desmarca |
| `reading_doubts` | solo titular; el admin ve el resumen sin nombres (`reading_doubts_summary`) | titular (forzado) |
| `search_readings()` RPC | con permisos del invocador | no aplica |
| bucket `lecturas` (Storage) | admin del programa de la carpeta; integrantes solo el PDF de una lectura publicada | admin del programa de la carpeta |
| `project_member_emails(p)` RPC | correos de integrantes aceptados, solo para integrantes o `can_manage` (para compartir la carpeta de Drive) | no aplica |

El trigger `guard_member_update` impide que un integrante cambie su propio `role` o `author_order` y que quien administra acepte una invitación en nombre de otro.

Los triggers permiten todo cuando `auth.uid()` es nulo (SQL Editor o service role), lo que hace posible promover al primer coordinador.

Las políticas se probaron en Postgres 16 con un esquema `auth` simulado: escalamiento de rol, autoaceptación, lectura cruzada de registros y suplantación de autor quedan bloqueados. Las de la migración de diciembre 2026 también: agenda ajena, eventos de grupos ajenos, publicar para todos sin ser coordinador, mensajes y asesor de proyectos ajenos, residente cambiando su rol y mensajes del asesor insertados desde el cliente. Las de proyectos propios (33 casos): creador forzado y agregado como investigador principal, integrante sin permiso de editar proyecto, tareas, color ni equipo, creador sin poder aceptar invitaciones ajenas ni reasignar el proyecto, documentos y correos invisibles para invitados pendientes y ajenos, URL no https rechazada, y coordinador que crea sin volverse autor. Las del expediente y pendientes compartidos (27 casos): titular y autor forzados, paciente y notas invisibles para otros residentes y para coordinación, compartir solo con grupo propio, integrante del grupo sin poder borrar, descompartir ni editar notas ajenas, pendientes asignados solo a compañeros y sin poder alterar quién los asignó, tareas de integrantes editables solo por su autor o quien administra. Las de ruta guiada y seguimiento (31 casos): tipo de estudio, semanas de seguimiento y celular con formato inválido rechazados; contactos visibles para integrantes y quien administra y vacíos para invitados pendientes y ajenos; integrante sin poder cambiar guía, fase ni inicio de tareas ajenas pero sí marcarlas; recordatorios y envíos con autor forzado; historial de envíos que solo crece al cambiar de estado; envíos sin cambiar de autor ni URL no https; invitado pendiente sin ver envíos ni recordatorios; ideas privadas y planes de congresos invisibles para otros; `ai_usage` sin escritura desde el cliente. Las de estudio, comunidad y referencias (34 casos): creador de programa como admin, autoinscripción como integrante, programa cerrado en solicitud, sin autopromoverse; `people_status` limitado a contactos; mensajes con remitente forzado, bloqueados a no contactos y permitidos a coordinación, destinatario que solo marca leído; admin que asigna guardias a integrantes y ajeno que no; plan, tema y fuente compartidos visibles para integrantes, `search_chunks` bloqueado a ajenos; no editores sin agregar temas ni compartir evaluaciones; evaluaciones privadas y tarjetas invisibles para el admin, que sí ve actividad e intentos; actividad de estudio agregada por día; `shared_docs` solo https y de su programa; `refs` por alcance; registro con `program_id` que inscribe, `program_id` inválido que no rompe el registro, y anónimo que solo ve programas abiertos. Las de avisos, autoría y documentos (41 casos): avisos de invitación, solicitud, aceptación, asignación, hecho, fase y chat; agrupación; avisos invisibles para otros e inmutables salvo `read_at`; `notify` no invocable; coautor sin invitar ni autopromoverse, primer autor que administra pero no borra; invitado pendiente sin avisos del proyecto ni documentos; titular de documento forzado e inmutable; ajeno sin leer, escribir ni compactar; temas de canal validados; autodesignación con aviso público y bloqueada si el programa la desactiva. Las de programas con código (migración 14): creador que entra como integrante, autopromoción y nombramiento por otro admin bloqueados, huella invisible, código ajeno sin efecto, código incorrecto que cuenta intento, código correcto que promueve con aviso, lista pública, disponibilidad con titular forzado, clases solo de admins, pendiente de agenda creado y movido al cambiar de presentador, y cambio de año idempotente que sube R1 y egresa al R4 de un programa de 4 años. Las de etapas (migración 15): migración idempotente de fases a etapas (incluida la papelera y la ruta de caso), marca con autor forzado, punto con formato inválido rechazado, invitado pendiente sin ver, marcar ni desmarcar, integrante sin cambiar la etapa, aviso de etapa, recordatorio que no se repite dentro del plazo, `remind_stalled_projects` no invocable por usuarios, movimiento que reinicia el plazo, plazo fuera de rango rechazado y proyecto restaurado de la papelera con sus marcas. Las del banco de ideas (migración 16): autor 1 automático al publicar, idea privada invisible, solicitud con estado, orden y rol forzados, sin solicitar en ideas privadas ni agregarse a la propia, sin autoaceptarse ni cambiar su orden, aviso de solicitud y de aceptación, reordenar con el índice único, coautor que sigue viendo la idea al dejar de compartirse, quien publicó no puede salir, coautor que sale, borrar la idea sin aviso de rechazo y restaurarla con sus autores desde la papelera. Las de portafolio y convocatorias (migración 18): residente sin agregar congresos ni convocatorias, admin que agrega congreso con autor forzado y no edita ajenos, URL no https rechazada, convocatoria de programa con aviso a integrantes e invisible al salir del programa, integrante sin editar ni borrar convocatorias, portafolio invisible para otros, aviso de logro al aceptar un envío y convocatoria restaurada de la papelera. Las del panel (migración 19): residente sin resumen ni saludo, admin que ve los proyectos de su programa con equipo y conteos, saludo que avisa al equipo sin avisar a quien lo manda y no se repite en la semana, plantillas solo de admins con autor forzado, URL no https y etapa inválida rechazadas, integrante que lee pero no edita ni borra, plantilla invisible al salir del programa y restaurada de la papelera. Las de lectura guiada (migración 20): residente sin crear lecturas ni subir PDF, subida a carpeta de otro programa rechazada, borrador invisible con sus páginas y su PDF, aviso al publicar, lectura y PDF visibles al publicarse sin poder editarlos, avance con titular forzado que no retrocede, terminar sin leer o con 2 puntos clave rechazado, búsqueda con fragmento por página, dudas invisibles para el admin salvo el resumen, admin que ve el avance sin editarlo, restaurar de la papelera sin aviso duplicado y ex integrante sin acceso.

### Agregar una migración

Crear `supabase/migrations/AAAAMMDDHHMMSS_descripcion.sql`, con RLS para toda tabla nueva. Se aplica pegándolo en el SQL Editor de Supabase o corriendo a mano el workflow `supabase.yml` con la casilla **migraciones** (requiere el secret `SUPABASE_DB_URL`; la primera vez, `ya_aplicadas_hasta` marca como aplicadas las que se corrieron a mano).

## 7. Despliegue

### Secrets de GitHub Actions (Settings, Secrets and variables, Actions, Repository secrets)

Para el sitio se necesitan `SUPABASE_URL` y `SUPABASE_ANON_KEY`; para la IA, además `ANTHROPIC_API_KEY` y `SUPABASE_ACCESS_TOKEN`:

| Secret | Uso |
| --- | --- |
| `SUPABASE_URL` | Build del frontend (`VITE_SUPABASE_URL`) |
| `SUPABASE_ANON_KEY` | Build del frontend (`VITE_SUPABASE_ANON_KEY`); es pública por diseño, la protección es RLS |
| `ANTHROPIC_API_KEY` | Workflow `supabase.yml`: se guarda como secret de las Edge Functions en Supabase. Nunca llega al navegador |
| `SUPABASE_ACCESS_TOKEN` | Workflow `supabase.yml`: token personal (supabase.com/dashboard/account/tokens) para que la CLI despliegue funciones y secrets. El project ref sale de `SUPABASE_URL` |
| `RESEND_API_KEY` | Workflow `supabase.yml`: clave de Resend para mandar los códigos de administrador de programas |
| `OWNER_EMAIL` | Workflow `supabase.yml`: correo del dueño de la plataforma que recibe y autoriza los códigos |
| `SUPABASE_DB_URL` | Opcional, solo para aplicar migraciones desde `supabase.yml`: cadena del Session pooler (los runners de GitHub no tienen IPv6 para la conexión directa) |
| `GOOGLE_CLIENT_ID` | Opcional, solo para automatizar Drive. Build del frontend (`VITE_GOOGLE_CLIENT_ID`); Client ID de OAuth para Google Drive. Es público por diseño; no existe client secret en este flujo |

Nunca usar la `service_role` key en el frontend.

### Workflow

`deploy.yml`: en push a `main` o manual. `npm ci`, `npm run build` con los secrets, publica `dist` en Pages. Requiere Settings, Pages, Source: **GitHub Actions**.

Si faltan los secrets, el sitio muestra la pantalla `Setup` y escribe una advertencia en consola sin hacer peticiones. Si los secrets existen pero las migraciones no, muestra "Base de datos pendiente" y también advierte en consola (`warnSetup` en `src/lib/supabase.ts`).

`supabase.yml` (Desplegar IA en Supabase): en push a `main` que toque `supabase/functions/**` o manual. Comprueba la clave contra la API de Anthropic, la guarda con `supabase secrets set` junto con las variables opcionales del repositorio (`ADVISOR_MODEL`, `ADVISOR_DAILY_LIMIT`, `NOTES_*`, `GUIDE_*`, `IA_*`, pestaña Variables), despliega las cinco funciones (`asesor`, `notas`, `guia`, `ia`, `codigo`) con `supabase functions deploy --use-api` (CLI fijada en `supabase@3.6.0`, que usa `--remote=<ref>`; verificación de JWT activa) y comprueba que ninguna responde 404. Si se cambia de versión mayor de la CLI, revisar los flags.

No agregar el workflow de ejemplo de Jekyll que GitHub sugiere al activar Pages: publica el código fuente sin compilar (error 404 en `main.tsx`) y compite con `deploy.yml`.

### Asesor (Edge Function)

El asesor necesita desplegar `supabase/functions/asesor` y una clave de Anthropic. Sin ellos la app funciona y la pantalla Asesor muestra un aviso. Lo normal es hacerlo con el workflow `supabase.yml` (despliega las cinco funciones y la clave); lo siguiente es la alternativa manual.

1. Supabase, Edge Functions, Secrets: crear `ANTHROPIC_API_KEY` (console.anthropic.com). Opcionales: `ADVISOR_MODEL` (por omisión `claude-opus-5-5`) y `ADVISOR_DAILY_LIMIT` (mensajes por usuario en 24 horas, por omisión 60).
2. Desplegar: `supabase functions deploy asesor --project-ref TU_REF` con la CLI de Supabase, o crear la función `asesor` en el editor de Edge Functions del dashboard y pegar `index.ts`. Dejar activa la verificación de JWT.

La función valida la sesión, lee o crea el hilo con el cliente del usuario (RLS decide el acceso), arma el contexto del proyecto, llama a Claude con pensamiento adaptativo, búsqueda web (`web_search_20260318`, hasta 5 por respuesta), respaldo automático ante rechazos (`fallbacks: "default"`) y caché del prompt de sistema, transmite la respuesta por SSE y guarda los mensajes con service role. Nunca exponer `ANTHROPIC_API_KEY` en el frontend. En proyectos agrega el modo asesora (guía, no redacta secciones completas), los congresos próximos de la plataforma, los puntos marcados de la lista de verificación y, si viene de "Me atoré", la etapa. Herramientas propias: `buscar_pubmed` (esearch y esummary), `verificar_cita` (PubMed o CrossRef) y `agregar_referencias` (a `refs` con el cliente del usuario); al terminar verifica cada PMID y DOI de la respuesta y agrega la lista "Verificación de citas". Necesita salida a `eutils.ncbi.nlm.nih.gov` y `api.crossref.org` (permitida por omisión en Supabase).

### Notas clínicas (Edge Function `notas`)

Usa la misma `ANTHROPIC_API_KEY` del asesor. Opcionales: `NOTES_MODEL` (por omisión `claude-opus-5-5`) y `NOTES_DAILY_LIMIT` (notas por usuario en 24 horas, por omisión 80). Desplegar con `supabase functions deploy notas --project-ref TU_REF` o pegando `index.ts` en una función nueva `notas` del dashboard, con verificación de JWT activa.

Lee el paciente y sus notas con el cliente del usuario (RLS), sustituye nombre e ISH por marcadores, envía al modelo edad, sexo, cama, fechas, diagnóstico, notas previas, texto e imágenes, transmite por SSE y guarda la nota con el cliente del usuario. Las referencias del pie salen solo de citas de la búsqueda web (el modelo tiene prohibido escribir URL). Las imágenes pueden contener datos visibles del paciente: la interfaz pide recortarlos.

### Propuesta de ideas (Edge Function `guia`)

Usa la misma `ANTHROPIC_API_KEY`. Opcionales: `GUIDE_MODEL` (por omisión `claude-opus-5-5`) y `GUIDE_DAILY_LIMIT` (propuestas por usuario en 24 horas, por omisión 20, contadas en `ai_usage`). Desplegar con `supabase functions deploy guia --project-ref TU_REF` o pegando `index.ts` en una función nueva `guia`, con verificación de JWT activa. Recibe título, descripción, área y el catálogo de rutas; responde JSON validado por esquema (salida estructurada). Sin desplegarla, el asistente y el banco de ideas funcionan y solo falla "Pedir propuesta".

### Estudio, referencias y roles (Edge Function `ia`)

Usa la misma `ANTHROPIC_API_KEY`. Opcionales: `IA_MODEL` (por omisión `claude-opus-5-5`) y `IA_DAILY_LIMIT` (llamadas por usuario en 24 horas, por omisión 150, contadas en `ai_usage` como `ia:<acción>`). Desplegar con `supabase functions deploy ia --project-ref TU_REF` o pegando `index.ts` en una función nueva `ia`, con verificación de JWT activa. Redesplegar también `asesor` (contexto global, tema abierto y herramientas de agenda y tarjetas).

Acciones (`{ action, ... }`, respuesta JSON validada por esquema): `plan` (solo mes y título de cada tema) y `plan_detail` (resumen y subtemas de un lote de hasta 15 temas; `proposePlan` en `src/lib/study.ts` pide el esquema y luego los lotes de 10, para que ninguna llamada pase el límite de tiempo), `guide` y `slides` (con búsqueda web; devuelven también referencias y fuentes citadas), `cards`, `quiz`, `grade`, `refs_search` (búsqueda web), `ref_format` (busca las instrucciones para autores de la revista), `ref_parse`, `schedule` (PDF o texto de un rol con la lista de nombres), `classes` (calendario de clases de un programa: fecha, hora, tema, médico, lugar), `ocr` (PDF escaneado o fotos), `capture` (ordena una nota dictada o fotografiada: pendiente, tarjetas, idea o apunte), `verify_source` (búsqueda web; solo quien subió la fuente; guarda el resultado en la fuente con el cliente del usuario) `draft` (borrador de una sección del documento con el contexto del proyecto y solo sus referencias, citadas como {{n}}), `reading_prepare` (recorrido de una lectura con su página; necesita el texto del PDF) y `reading_ask` (duda sobre la lectura citando página y sección; guarda la duda). Las acciones con búsqueda web entregan su resultado con una herramienta estricta (`entregar`), porque la salida estructurada no se combina con citas. Lee temas y fragmentos con el cliente del usuario (RLS). Límites de Supabase: cada llamada se corta a los 150 s en el plan Free (400 s en los de pago) y tiene tope de CPU; al pasarlos responde 546 sin cuerpo. Por eso `ia` responde como flujo (espacios cada 10 s y al final el JSON, o `{ error }` con estado 200; `src/lib/ia.ts` lo interpreta), lee el modelo evento por evento con `call()` en lugar del ayudante `finalMessage()` del SDK (que reconstruye el JSON parcial de cada herramienta en cada fragmento y gasta CPU) y cancela la llamada a los `IA_TIMEOUT_SECONDS` (140 por omisión) con un mensaje claro. Los PDF escaneados se transcriben por lotes de 4 páginas convertidas en imágenes en el navegador (`pdfPagesAsImages` en `src/lib/extract.ts`). Si otras acciones largas (examen mensual, guía o presentación con búsqueda) llegan al límite, reducir elementos, subir `IA_TIMEOUT_SECONDS` con un plan de pago o usar un `IA_MODEL` más rápido. Los PDF se envían al modelo como documento (máximo 16 MB por archivo); los libros grandes se procesan por fragmentos de texto extraídos en el navegador.

### Códigos de administrador (Edge Function `codigo`)

Necesita los secrets de GitHub `RESEND_API_KEY` (resend.com, API Keys) y `OWNER_EMAIL` (correo del dueño que autoriza; nunca en el código); `supabase.yml` los pasa a Supabase. Opcionales en Variables: `RESEND_FROM` (remitente de un dominio verificado en Resend; por omisión `SARA <onboarding@resend.dev>`, que solo entrega al correo de la cuenta de Resend) y `SITE_URL` (enlace en el correo). Sin ellos la app funciona y "Solicitar código" muestra el aviso; coordinación puede nombrar administradores desde el programa.

### Documentos en tiempo real

No requieren configuración extra además de la migración 10: el contenido viaja por Realtime (`postgres_changes` sobre `doc_updates`, que la migración agrega a la publicación `supabase_realtime`). Los cursores con nombre usan un canal privado `doc:<id>` autorizado por las políticas de `realtime.messages`; si en Realtime, Settings, está activo "Allow public access" también funcionan, y si los canales privados fallan el documento se sigue sincronizando, solo no se ven los cursores. Al abrir un documento con más de 80 cambios guardados, el cliente los compacta en uno (`compact_doc`).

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
7. Envío automático de recordatorios (WhatsApp Business API o correo) a partir de `computeFollowUp` y del resumen semanal; hoy todo es dentro de la plataforma (resumen semanal en Inicio) y los mensajes se copian o se abren en WhatsApp a mano.
8. Notificaciones push del navegador para mensajes directos y el resumen del lunes.
9. Comentarios y sugerencias (control de cambios) en el editor de documentos; historial de versiones a partir de `docs.snapshot`.
10. Estadísticas de estudio por programa (retención de tarjetas, promedio por examen mensual) y examen final anual.
