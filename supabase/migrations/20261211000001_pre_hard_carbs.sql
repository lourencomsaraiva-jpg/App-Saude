-- Hidratos extra na véspera de treinos de qualidade, longos e provas; macros de descanso revistos (gordura 60 g, hidratos 225 g).
alter table public.profile add column if not exists pre_hard_carbs_g numeric not null default 60;
update public.profile set rest_carbs_g = 225, rest_fat_g = 60;
