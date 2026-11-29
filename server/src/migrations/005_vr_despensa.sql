-- Recargas automáticas do VR (não podem ser apagadas, senão renasceriam) e motivo de um item entrar na lista.

ALTER TABLE vr_transactions ADD COLUMN auto INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1));
ALTER TABLE shopping_items ADD COLUMN reason TEXT CHECK (reason IS NULL OR reason IN ('acabando', 'acabou'));

CREATE INDEX shopping_items_status ON shopping_items(status, created_at);
