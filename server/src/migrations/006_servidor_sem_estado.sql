-- Na Vercel cada requisição pode cair numa instância diferente: o que antes ficava na memória
-- do processo (limite de tentativas, horário do último alerta) passa a viver no banco.
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
) STRICT;

CREATE TABLE app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
