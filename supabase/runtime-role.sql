-- Execute com a CLI autenticada ou no SQL Editor, como administrador do banco.
-- A senha deve ser definida separadamente; nunca versionar credenciais.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'conferencia_backend') THEN
    CREATE ROLE conferencia_backend NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;
GRANT CONNECT ON DATABASE postgres TO conferencia_backend;
GRANT USAGE ON SCHEMA conferencia TO conferencia_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA conferencia TO conferencia_backend;
DO $$ DECLARE table_name text; BEGIN
  FOREACH table_name IN ARRAY ARRAY['units','users','sessions','login_attempts','locations','batches','documents','items','labels','audit','inventories','inventory_lines','count_push','print_stations','print_queue','print_links'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='conferencia' AND tablename=table_name AND policyname='backend_access') THEN
      EXECUTE format('CREATE POLICY backend_access ON conferencia.%I FOR ALL TO conferencia_backend USING (true) WITH CHECK (true)', table_name);
    END IF;
  END LOOP;
END $$;
-- O backend valida usuário/unidade nas rotas. Este papel não é concedido a
-- anon/authenticated e sua senha permanece exclusivamente no servidor.
