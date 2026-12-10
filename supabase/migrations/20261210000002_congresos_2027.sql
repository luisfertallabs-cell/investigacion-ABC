-- Congresos 2027 de cirugía general y especialidades quirúrgicas.
-- Fechas consultadas en fuentes públicas el 10 dic 2026.
-- confirmed = false: fuente no oficial o fechas aún no publicadas; revisar antes de usar.
-- abstract_deadline solo se llena cuando la fuente oficial la publica.

create or replace function public._sp(n text) returns smallint
language sql stable as $$ select id from public.specialties where name = n order by parent_id nulls first limit 1 $$;

insert into public.congresses
  (name, acronym, society, specialty_id, city, country, start_date, end_date, abstract_deadline, url, confirmed, created_by)
values
  -- Cirugía general
  ('Digestive Disease Week y reunión anual SSAT', 'DDW 2027', 'Society for Surgery of the Alimentary Tract',
   public._sp('Cirugía General'), 'Washington', 'Estados Unidos', '2027-05-15', '2027-05-18', null,
   'https://ddw.org', true, null),
  ('Congreso Internacional de Cirugía General', 'AMCG 2027', 'Asociación Mexicana de Cirugía General',
   public._sp('Cirugía General'), null, 'México', null, null, null,
   'https://amcg.org.mx', false, null),

  -- Urología
  ('Annual EAU Congress', 'EAU27', 'European Association of Urology',
   public._sp('Urología'), 'Ámsterdam', 'Países Bajos', '2027-03-19', '2027-03-22', '2026-11-01',
   'https://eaucongress.uroweb.org', true, null),
  ('AUA Annual Meeting', 'AUA 2027', 'American Urological Association',
   public._sp('Urología'), 'San Diego', 'Estados Unidos', '2027-05-21', '2027-05-24', '2026-11-02',
   'https://www.auanet.org/AUA2027', true, null),
  ('Congreso Nacional de Urología', 'SMU 2027', 'Sociedad Mexicana de Urología',
   public._sp('Urología'), null, 'México', null, null, null,
   'https://www.smu.org.mx', false, null),

  -- Angiología y cirugía vascular
  ('Charing Cross International Symposium', 'CX 2027', 'Charing Cross Symposium',
   public._sp('Angiología y Cirugía Vascular'), 'Londres', 'Reino Unido', '2027-04-06', '2027-04-08', '2026-09-25',
   'https://www.cxsymposium.com', true, null),
  ('Vascular Annual Meeting', 'VAM 2027', 'Society for Vascular Surgery',
   public._sp('Angiología y Cirugía Vascular'), 'San Diego', 'Estados Unidos', '2027-06-02', '2027-06-05', null,
   'https://vam.vascular.org', true, null),
  ('Congreso Internacional de Angiología, Cirugía Vascular y Endovascular', 'SMACVE 2027',
   'Sociedad Mexicana de Angiología, Cirugía Vascular y Endovascular',
   public._sp('Angiología y Cirugía Vascular'), null, 'México', null, null, null,
   null, false, null),

  -- Subespecialidades (visibles solo si el usuario las activa)
  ('ASCRS Annual Scientific Meeting', 'ASCRS 2027', 'American Society of Colon and Rectal Surgeons',
   (select id from public.specialties where name = 'Cirugía Colorrectal'), 'Nueva Orleans', 'Estados Unidos',
   '2027-05-22', '2027-05-25', null, 'https://fascrs.org', false, null),
  ('Congreso Internacional de Cirugía Endoscópica', 'AMCE 2027', 'Asociación Mexicana de Cirugía Endoscópica',
   (select id from public.specialties where name = 'Cirugía de Mínima Invasión'), 'Guadalajara', 'México',
   '2027-05-04', '2027-05-08', null, 'https://amce.com.mx', true, null),
  ('EHS Annual International Congress', 'EHS 2027', 'European Hernia Society',
   (select id from public.specialties where name = 'Pared Abdominal'), 'Amberes', 'Bélgica',
   '2027-06-02', '2027-06-04', '2027-02-01', 'https://europeanherniasociety.eu/ehs2027/', false, null),
  ('IFSO World Congress', 'IFSO 2027', 'International Federation for the Surgery of Obesity and Metabolic Disorders',
   (select id from public.specialties where name = 'Cirugía Bariátrica y Metabólica'), 'París', 'Francia',
   '2027-08-24', '2027-08-27', null, 'https://www.ifso.com', false, null);

drop function public._sp(text);
