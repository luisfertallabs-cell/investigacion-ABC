/**
 * Temas de cirugía por aparatos y sistemas, para estudiar fuera del plan.
 * `subs` son las subespecialidades (nombres del catálogo `specialties`) a las que cada
 * sistema interesa más: con ellas se ordenan y resaltan las sugerencias.
 */
export interface OrganSystem {
  key: string
  name: string
  subs: string[]
  topics: string[]
}

export const SYSTEMS: OrganSystem[] = [
  {
    key: 'cuello', name: 'Cuello', subs: ['Cirugía Endocrina', 'Cirugía Oncológica', 'Trauma y Cirugía de Urgencias'],
    topics: ['Anatomía quirúrgica del cuello y sus triángulos', 'Nódulo tiroideo y clasificación Bethesda', 'Cáncer diferenciado de tiroides', 'Hipertiroidismo quirúrgico', 'Hiperparatiroidismo primario', 'Tiroidectomía y sus complicaciones', 'Masas de cuello en el adulto', 'Trauma penetrante de cuello por zonas'],
  },
  {
    key: 'mama', name: 'Mama', subs: ['Cirugía de Mama', 'Cirugía Oncológica'],
    topics: ['Evaluación de la masa mamaria y BI RADS', 'Cáncer de mama temprano', 'Ganglio centinela y manejo axilar', 'Cirugía conservadora y mastectomía', 'Patología benigna de la mama', 'Cáncer de mama hereditario'],
  },
  {
    key: 'esofago', name: 'Esófago', subs: ['Cirugía Esofagogástrica', 'Cirugía de Mínima Invasión', 'Endoscopia Quirúrgica'],
    topics: ['Enfermedad por reflujo y funduplicatura', 'Hernia hiatal y paraesofágica', 'Acalasia y miotomía', 'Esófago de Barrett', 'Cáncer de esófago', 'Perforación esofágica'],
  },
  {
    key: 'estomago', name: 'Estómago y duodeno', subs: ['Cirugía Esofagogástrica', 'Cirugía Oncológica', 'Cirugía Bariátrica y Metabólica'],
    topics: ['Úlcera péptica complicada', 'Hemorragia digestiva alta', 'Cáncer gástrico', 'Tumores del estroma gastrointestinal', 'Obstrucción del vaciamiento gástrico', 'Síndromes posgastrectomía'],
  },
  {
    key: 'bariatrica', name: 'Obesidad y metabolismo', subs: ['Cirugía Bariátrica y Metabólica', 'Cirugía de Mínima Invasión'],
    topics: ['Indicaciones de cirugía bariátrica y metabólica', 'Manga gástrica', 'Bypass gástrico en Y de Roux', 'Complicaciones de la cirugía bariátrica', 'Cirugía de revisión bariátrica', 'Seguimiento nutricional poscirugía'],
  },
  {
    key: 'intestino', name: 'Intestino delgado', subs: ['Trauma y Cirugía de Urgencias', 'Cirugía Colorrectal'],
    topics: ['Oclusión intestinal', 'Isquemia mesentérica', 'Enfermedad de Crohn quirúrgica', 'Fístulas enterocutáneas', 'Divertículo de Meckel', 'Síndrome de intestino corto'],
  },
  {
    key: 'apendice', name: 'Apéndice', subs: ['Trauma y Cirugía de Urgencias', 'Cirugía de Mínima Invasión'],
    topics: ['Apendicitis aguda y escalas diagnósticas', 'Apendicitis complicada', 'Manejo no operatorio de la apendicitis', 'Tumores del apéndice'],
  },
  {
    key: 'colon', name: 'Colon y recto', subs: ['Cirugía Colorrectal', 'Cirugía Oncológica', 'Cirugía de Mínima Invasión'],
    topics: ['Diverticulitis aguda', 'Cáncer de colon', 'Cáncer de recto y terapia neoadyuvante', 'Colitis ulcerosa quirúrgica', 'Vólvulo de colon', 'Fuga de anastomosis colorrectal', 'Estomas y sus complicaciones', 'Recuperación mejorada (ERAS) en colorrectal'],
  },
  {
    key: 'ano', name: 'Ano y periné', subs: ['Cirugía Colorrectal'],
    topics: ['Enfermedad hemorroidal', 'Fisura anal', 'Absceso y fístula anal', 'Enfermedad pilonidal', 'Cáncer anal', 'Prolapso rectal'],
  },
  {
    key: 'higado', name: 'Hígado', subs: ['Cirugía Hepatopancreatobiliar', 'Trasplantes', 'Cirugía Oncológica'],
    topics: ['Anatomía segmentaria hepática', 'Lesiones hepáticas benignas', 'Hepatocarcinoma', 'Metástasis hepáticas colorrectales', 'Absceso hepático', 'Trauma hepático'],
  },
  {
    key: 'biliar', name: 'Vía biliar', subs: ['Cirugía Hepatopancreatobiliar', 'Cirugía de Mínima Invasión', 'Endoscopia Quirúrgica'],
    topics: ['Colecistitis aguda y guías de Tokio', 'Coledocolitiasis', 'Colangitis aguda', 'Lesión de vía biliar y visión crítica de seguridad', 'Quistes de colédoco', 'Colangiocarcinoma'],
  },
  {
    key: 'pancreas', name: 'Páncreas', subs: ['Cirugía Hepatopancreatobiliar', 'Cirugía Oncológica'],
    topics: ['Pancreatitis aguda y clasificación de Atlanta', 'Necrosis pancreática infectada', 'Pancreatitis crónica quirúrgica', 'Neoplasias quísticas del páncreas', 'Adenocarcinoma de páncreas', 'Pancreatoduodenectomía y fístula pancreática'],
  },
  {
    key: 'bazo', name: 'Bazo', subs: ['Trauma y Cirugía de Urgencias', 'Cirugía de Mínima Invasión'],
    topics: ['Trauma esplénico', 'Esplenectomía electiva', 'Sepsis posesplenectomía y vacunación'],
  },
  {
    key: 'pared', name: 'Pared abdominal y hernias', subs: ['Pared Abdominal', 'Cirugía de Mínima Invasión'],
    topics: ['Hernia inguinal', 'Hernia femoral', 'Hernia umbilical y epigástrica', 'Hernia incisional', 'Separación de componentes', 'Diástasis de rectos', 'Mallas: tipos y posiciones'],
  },
  {
    key: 'suprarrenal', name: 'Glándulas suprarrenales', subs: ['Cirugía Endocrina', 'Cirugía de Mínima Invasión'],
    topics: ['Incidentaloma suprarrenal', 'Feocromocitoma', 'Hiperaldosteronismo primario', 'Adrenalectomía laparoscópica'],
  },
  {
    key: 'trauma', name: 'Trauma', subs: ['Trauma y Cirugía de Urgencias', 'Cuidados Intensivos Quirúrgicos'],
    topics: ['Atención inicial del politraumatizado', 'Control de daños', 'Trauma abdominal cerrado', 'Trauma abdominal penetrante', 'Trauma de tórax', 'Síndrome compartimental abdominal', 'Transfusión masiva'],
  },
  {
    key: 'critico', name: 'Paciente quirúrgico crítico', subs: ['Cuidados Intensivos Quirúrgicos', 'Trauma y Cirugía de Urgencias', 'Trasplantes'],
    topics: ['Sepsis de origen abdominal', 'Choque y reanimación', 'Nutrición en el paciente quirúrgico', 'Infección de sitio quirúrgico', 'Tromboprofilaxis', 'Equilibrio ácido base y electrolitos'],
  },
  {
    key: 'vascular', name: 'Vascular', subs: ['Trauma y Cirugía de Urgencias'],
    topics: ['Isquemia arterial aguda', 'Enfermedad arterial periférica', 'Aneurisma de aorta abdominal', 'Trombosis venosa profunda', 'Acceso vascular para hemodiálisis'],
  },
  {
    key: 'piel', name: 'Piel y tejidos blandos', subs: ['Cirugía Oncológica'],
    topics: ['Melanoma', 'Sarcoma de tejidos blandos', 'Infecciones necrosantes de tejidos blandos', 'Cicatrización y manejo de heridas'],
  },
  {
    key: 'trasplante', name: 'Trasplantes', subs: ['Trasplantes'],
    topics: ['Procuración multiorgánica', 'Trasplante renal', 'Trasplante hepático', 'Inmunosupresión y rechazo'],
  },
  {
    key: 'minima', name: 'Técnica y mínima invasión', subs: ['Cirugía de Mínima Invasión', 'Endoscopia Quirúrgica'],
    topics: ['Neumoperitoneo y acceso laparoscópico', 'Energía en cirugía', 'Cirugía robótica', 'Suturas y anastomosis', 'Endoscopia diagnóstica y terapéutica'],
  },
]

/** Sistemas ordenados por afinidad con la subespecialidad elegida (los afines primero). */
export function systemsFor(sub: string) {
  if (!sub) return SYSTEMS.map((s) => ({ ...s, match: false }))
  const withMatch = SYSTEMS.map((s) => ({ ...s, match: s.subs.includes(sub) }))
  return [...withMatch.filter((s) => s.match), ...withMatch.filter((s) => !s.match)]
}

/** Nombre del plan personal donde se guardan los temas elegidos por sistemas. */
export const SYSTEMS_PLAN = 'Temas por sistemas'
