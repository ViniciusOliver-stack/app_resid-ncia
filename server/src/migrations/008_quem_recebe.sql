-- Quem recebe: o morador que adiantou o dinheiro de uma compra da casa. Os outros pagam a parte deles a essa pessoa.
-- Vazio = sem destinatário entre os moradores (ex.: boleto pago direto ao fornecedor) e nas contas fixas.
ALTER TABLE charges ADD COLUMN payee_id INTEGER REFERENCES users(id);
