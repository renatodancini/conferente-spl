# Conferente — documentação do projeto e do sistema

Referência da implementação local revisada em **8 de dezembro de 2026**. A aplicação se apresenta como **Conferência**. O manifesto do frontend identifica a versão `20261126-update-banner`. Esta revisão descreve o conteúdo do repositório e os testes executados localmente.

## 1. Objetivos e escopo

O Conferente apoia o recebimento de peças nas filiais, da importação da NF-e até a conferência das quantidades e a identificação da alocação para armazenagem. A equipe pode acompanhar pendências, registrar divergências e exportar resultados.

| Objetivo do projeto | Capacidade entregue | Indicador proposto para validar o resultado |
| --- | --- | --- |
| Padronizar o recebimento | Lotes, estados de conferência, permissões e exportação | Percentual de recebimentos conferidos no sistema por filial |
| Reduzir erros e retrabalho | Comparação entre faturado e recebido, leitura de código, detecção de duplicidade | Divergências por 100 linhas e retrabalho por recebimento |
| Agilizar a liberação de peças | Leitura contínua, alocações reutilizáveis e etiquetas | Tempo entre chegada e liberação operacional |
| Dar visibilidade às pendências | Painel por unidade e detalhes pesquisáveis | Conferências abertas e tempo em aberto |

Os indicadores propostos precisam de baseline e metas aprovados pela operação. O painel entrega contagens e volumes. O escopo da aplicação termina na conferência, identificação e exportação. Movimentação de estoque em ERP, integração com SEFAZ, aprovação formal de divergência por supervisor e distribuição física exigem processos ou integrações adicionais.

Fontes de projeto [Objetivos do Conferente](objetivos-conferente.svg) e [levantamento histórico de requisitos](Requisitos_Sistema_Conferencia.html). Para o comportamento atual, use esta documentação em conjunto com o código e os testes.

## 2. Perfis e unidades

| Ação | Operador (`operator`) | Administrador (`admin`) | Administrador geral (`superadmin`) |
| --- | --- | --- | --- |
| Consultar painel, conferências e cadastros | Própria unidade | Todas ou filial selecionada | Todas ou filial selecionada |
| Importar, contar, concluir e editar cadastros operacionais | Própria unidade | Própria unidade | Filial selecionada |
| Reabrir conferência | Indisponível | Própria unidade | Filial selecionada |
| Consultar equipe e auditoria | Indisponível | Unidade em consulta | Todas as unidades |
| Criar operador ou administrador de unidade e ativar/desativar contas autorizadas | Indisponível | Própria unidade | Qualquer unidade |
| Cadastrar unidades e criar administrador geral | Indisponível | Indisponível | Disponível |

Administradores alternam o contexto pelo seletor de filiais. A preferência fica no navegador por usuário. **Todas as filiais** permite leitura e exportação, com alterações operacionais bloqueadas. Administração de contas e unidades segue as permissões próprias dessas rotas. Um usuário pode trocar a própria senha. A API bloqueia a alteração do próprio estado ativo e reserva o gerenciamento de contas gerais ao `superadmin`.

## 3. Requisitos funcionais e critérios de aceite

Os IDs abaixo identificam o comportamento atual para manutenção e homologação. As validações indicadas como interface descrevem o fluxo normal do navegador.

| ID | Requisito | Critério verificável |
| --- | --- | --- |
| RF-01 | Autenticar e encerrar sessão | Uma conta ativa entra com e-mail e senha. Logout, troca de senha e alteração administrativa do estado ativo invalidam as sessões correspondentes. |
| RF-02 | Alternar unidade e aplicar permissões | Operador trabalha na própria unidade. Administrador local consulta outras e recebe `403` ao tentar alterá-las. O geral pode operar na unidade selecionada. |
| RF-03 | Administrar unidades e contas | O geral cadastra unidades e usuários de qualquer perfil. O local cadastra operadores e administradores da própria unidade. E-mail duplicado gera conflito. |
| RF-04 | Importar NF-e em lote | Selecionar de 1 a 30 XML válidos cria uma conferência aberta. Um arquivo inválido, uma NF duplicada na unidade ou excesso de itens cancela o envio inteiro. |
| RF-05 | Consultar itens | Selecionar lote e filtrar por código, GTIN, descrição, NF ou status mostra previsto, conferido e alocação. |
| RF-06 | Conferir por leitura | Leitura identifica uma única linha no lote e soma quantidade conforme o formato. Código desconhecido, ambíguo ou linha que já atingiu o previsto gera mensagem e preserva a contagem. |
| RF-07 | Ajustar quantidade manualmente | Salvar uma linha aberta grava a quantidade informada. Se a contagem anterior divergir da gravada no banco, a API retorna `409`. |
| RF-08 | Confirmar excedente e escolher etiquetas | Se o bip exceder o saldo, a interface pede confirmação da divergência. Quando o bip representa quantidade diferente de 1 ou excede o saldo, a janela permite de 1 a 500 etiquetas. Cancelar preserva a contagem. |
| RF-09 | Concluir e reabrir | A interface pede confirmação. Concluir bloqueia novas contagens e preserva divergências e pendências. Administrador autorizado pode reabrir. |
| RF-10 | Cadastrar alocação | Código e mensagem ficam na filial, com habilitação de impressão por código. Ao encontrar uma peça sem alocação, a interface oferece cadastro e retoma a contagem após salvar. |
| RF-11 | Importar e exportar alocações | CSV válido atualiza códigos da unidade de forma atômica. Em repetição dentro do mesmo arquivo, vence a última linha. A importação habilita a impressão para os códigos importados. |
| RF-12 | Imprimir após a contagem | Uma operação elegível salva a contagem antes de enviar etiquetas. Falha no envio mantém a contagem e permite nova tentativa explícita. |
| RF-13 | Gerar etiquetas avulsas | O usuário pode adicionar e remover registros, importar CSV, visualizar modelo e imprimir a lista. A lista persiste por unidade. |
| RF-14 | Acompanhar indicadores | O painel apresenta volumes planejado e realizado, linhas, notas, conferências abertas e alocações. Detalhes permitem busca, filtro de filial e paginação. |
| RF-15 | Exportar conferência | O CSV traz o resultado no escopo selecionado e calcula `diferenca = conferido - esperado`. |
| RF-16 | Consultar auditoria | Administradores podem consultar as 200 entradas mais recentes do escopo aplicável. Alterações auditadas registram usuário, unidade, operação, horário e detalhes. |
| RF-17 | Informar nova versão | O navegador verifica o manifesto da versão e exibe aviso quando há atualização. Após carregar a versão nova, o aviso desaparece. |

### Regras da NF-e

- A entrada aceita raiz `NFe` ou `nfeProc`. Quando a versão é declarada, deve ser `4.00`. Quando o protocolo informa `cStat`, são aceitos `100` e `150`. A validação é estrutural e lê o protocolo presente no XML. Validação XSD, assinatura e situação fiscal consultada na SEFAZ ficam fora do fluxo.
- A interface limita o total dos arquivos a 2.500.000 bytes. A API limita o lote a 5.000 linhas, cada XML a 2.000.000 caracteres e aplica o limite geral ao JSON da requisição. XML malformado, `DOCTYPE` e `ENTITY` são rejeitados.
- Campos operacionais extraídos incluem `nNF`, `cProd`, `cEAN`, `xProd`, `qCom` e `uCom`. `SEM GTIN` é tratado como ausência de GTIN. Códigos permanecem como texto para preservar zeros.
- A identidade para duplicidade usa `infNFe/@Id` ou a combinação de documento do emitente, série e número. A API grava HMAC dessa identidade e o número da nota. O XML original fica fora da persistência da aplicação.

### Regras de contagem e impressão

- A busca do leitor compara código interno e GTIN no lote, ignorando espaços e diferenças de caixa. Código simples soma uma unidade. Um prefixo `P` em código simples recebe uma segunda tentativa pelo código interno se a comparação completa falhar.
- VDA composto usa `P` para peça e `Q` para quantidade. Exemplo `@PA9584620296@Q5@` soma 5. O formato Mercedes `A  0009973612        00005,00` identifica `A  0009973612` e soma 5. O número de etiquetas é escolhido separadamente.
- A captura global atende leitores que emulam teclado, com sequência rápida e Enter ou Tab ao final, enquanto a página está ativa. Login, campos sensíveis e janelas abertas têm tratamento próprio. Se existir um único lote aberto, ele é selecionado automaticamente.
- O banco usa `numeric(20,6)`. A API aceita quantidades não negativas de até seis casas decimais. A apresentação habitual é de duas casas. Os status de linha são **Conferido** quando as quantidades coincidem, **Pendente** quando a contagem é zero e existe diferença e **Divergência** para as demais diferenças, inclusive conferência parcial.
- Com impressão automática ativa, a interface verifica o destino antes de salvar. Em regra, imprime após bip ou ao atingir manualmente a quantidade esperada. O cadastro de uma nova alocação durante a contagem também aciona impressão, inclusive com o modo automático desativado. Alocação com impressão desabilitada permite a contagem e suprime a etiqueta.
- O cadastro de alocação e a contagem são gravações distintas. Se a contagem falhar após o cadastro, a alocação pode permanecer salva. A API de contagem controla unidade, lote aberto e valor anterior. A confirmação do excedente e a exigência de alocação são regras da interface.

### Contratos de arquivos

| Arquivo | Campos e formato | Limite e comportamento |
| --- | --- | --- |
| Alocações | `barcode_code;custom_message` | 1 a 100.000 registros. Código e mensagem obrigatórios. Pode ser enviado via JSON como texto ou gzip em Base64. |
| Etiquetas | `codigo;descricao;alocacao` | 1 a 5.000 registros. `locacao` é alias aceito. Código obrigatório. A importação acrescenta registros à lista. |
| Exportação de alocações | `barcode_code;custom_message` | Inclui código e mensagem. Uma exportação consolidada omite a filial de origem e o estado de impressão. |
| Exportação de conferência | `lote;nota;codigo;codigo_barras;descricao;esperado;conferido;diferenca` | Inclui todo o escopo da rota, independentemente do filtro de tela. |

CSV de entrada aceita UTF-8 com BOM opcional, valores entre aspas e vírgula ou ponto e vírgula como separador. A API limita o texto de alocações a 32.000.000 caracteres, o gzip descompactado a 32.000.000 bytes e o JSON de alocações a 4.000.000 bytes. Etiquetas têm limite de 2.000.000 caracteres no CSV. O limite em linhas continua sujeito ao tamanho do conteúdo. As exportações incluem BOM, usam ponto e vírgula e prefixam células que podem ser interpretadas como fórmulas. Exemplos em [samples](samples/).

## 4. Guia de operação

1. Entre com a conta da equipe. Se tiver seletor de filiais, escolha a unidade que recebeu as peças.
2. Em **Importar NF-e**, selecione os XML. O novo lote fica selecionado após a importação. Para retomar um recebimento, selecione seu lote na conferência.
3. Bipe ou digite o código da peça e confirme. Quando solicitado, escolha a quantidade de etiquetas, avalie a diferença e cadastre a alocação. O vínculo usa GTIN quando disponível e código interno na ausência dele.
4. Use a busca e os filtros para investigar pendências e divergências. Para linhas ambíguas, use o ajuste manual na linha correta. Em conflito de edição, atualize a tela e confira a quantidade salva antes de reenviar.
5. Conclua o lote após a revisão operacional. Exporte o resultado quando necessário. Um administrador autorizado pode reabrir para correções.
6. Use **Alocações** para manter mensagens de armazenagem e **Etiquetas de prateleira** para preparar, visualizar e imprimir etiquetas avulsas de 100 × 25 mm.

### Estação de impressão

| Modo | Configuração | Comportamento |
| --- | --- | --- |
| Navegador | Abra **Impressora deste computador** e use a seleção ou etiqueta de teste. | Usa o destino e o modo de impressão do navegador, preservando configuração anterior. Impressão silenciosa depende do Chrome configurado para isso. |
| Conector Windows | Instale o driver e o Node.js 24 no PC, baixe o instalador pela tela do sistema, execute-o e autorize o pareamento no Windows. Selecione a impressora na interface. | Serviço em `127.0.0.1:18191`, instalado em `%LOCALAPPDATA%\ConferenciaPrint` e iniciado no login do usuário Windows. Envia os pedidos ao spooler local. |

O operador pode fazer a seleção inicial quando falta um destino. Administradores podem trocar o destino pela interface. A configuração do conector pertence ao perfil Windows da estação. Reexecute o instalador para atualizar o conector. Após falha de impressão, confira o spooler e use **Reimprimir última etiqueta** na sessão atual. A aceitação pelo spooler confirma o envio. A saída física, o alinhamento e a legibilidade devem ser conferidos na estação.

## 5. Arquitetura e componentes

```mermaid
flowchart LR
    L[Leitor USB em modo teclado] --> F[Navegador]
    F -->|HTTPS e JSON| A[API Express na Vercel]
    A -->|PostgreSQL com TLS| D[(Supabase - schema conferencia)]
    F -->|HTTP loopback| C[Conector Windows]
    C --> S[Spooler Windows]
    F -->|Modo navegador| S
    S --> I[Impressora térmica]
```

| Área | Fonte | Responsabilidade |
| --- | --- | --- |
| Interface | [public/index.html](public/index.html), [public/app.js](public/app.js) | SPA em HTML, CSS e JavaScript, com painel responsivo e formulários de operação. |
| Leitura e etiquetas | [public/barcode.js](public/barcode.js), [public/label-template.js](public/label-template.js), [public/labels.css](public/labels.css) | Interpretação do bip e composição visual da etiqueta. |
| API | [src/app.js](src/app.js), [src/server.js](src/server.js), [api/index.js](api/index.js) | Rotas Express, autorização, ponto de entrada local e função Vercel. |
| Domínio | [src/domain.js](src/domain.js), [src/nfe-identity.js](src/nfe-identity.js) | XML, CSV, decimais, senha e identidade fiscal protegida. |
| Persistência | [src/db.js](src/db.js), [supabase/schema.sql](supabase/schema.sql), [supabase/runtime-role.sql](supabase/runtime-role.sql) | Pool PostgreSQL, transações, tabelas e permissões. PGlite em memória para testes. |
| Conector | [public/printer-client.js](public/printer-client.js), [public/print-agent](public/print-agent/) | Pareamento, seleção de impressora, fila e renderização nativa via PowerShell e `PrintDocument`. |

O servidor mantém o estado operacional no banco. O navegador mantém preferências de interface, contexto de filial e token local do conector. A fila do conector é serial e retém os últimos 200 identificadores de pedido para deduplicação. Reimpressão explícita usa novo identificador. Nas contagens, o backend bloqueia a linha e o lote na transação e compara o valor anterior para detectar edições concorrentes. Importações, alterações e seus registros de auditoria são gravados em transações nas operações correspondentes.

O protocolo do conector local usa `GET /health` para disponibilidade, `POST /pair` para pareamento com aprovação na estação, `GET /printers` para listar destinos, `POST /settings` com `printer` para salvar o destino e `POST /print` com `id` e `labels` para enviar de 1 a 500 etiquetas. Cada etiqueta leva `code`, `description` e `location`. Listagem, configuração e impressão usam `Authorization: Bearer <token>` do pareamento local.

## 6. Modelo de dados

| Tabela em `conferencia` | Conteúdo e vínculos |
| --- | --- |
| `units` | Filial e nome. Referência de usuários, lotes, documentos, locações, etiquetas e auditoria. |
| `users` | Unidade de origem, e-mail único, hash da senha, perfil e estado ativo. |
| `sessions` | Hash do token, usuário e validade. |
| `login_attempts` | Hash do e-mail usado no login, contador e início da janela. |
| `batches` | Lote de conferência, unidade, nome, estado `open` ou `closed` e criação. |
| `documents` | NF-e, lote, unidade, número e identidade protegida única por unidade. |
| `items` | Linha da NF-e, código, GTIN opcional, descrição, unidade de medida, previsto e conferido. |
| `locations` | Mensagem e habilitação de impressão, com chave composta por unidade e código. |
| `labels` | Registro avulso com identificador, unidade, código, descrição e alocação. |
| `audit` | Usuário, unidade de contexto, ação, detalhes em JSON e timestamp. |

Relacionamentos principais `unidade → lote → documento → item`. A associação da peça à alocação ocorre pela consulta de código no contexto da filial, sem chave estrangeira de item para alocação. A auditoria guarda alterações de importação, contagem, conclusão/reabertura, cadastros e ações administrativas. O limite de consulta de 200 eventos é distinto de uma política de retenção.

## 7. Contrato da API

Base `/api`. Requisições de escrita usam `application/json`, inclusive para logout e remoção. A sessão é transmitida pelo cookie `session`. Quando presente em escrita, `Origin` deve corresponder à origem de `APP_URL`. Administradores podem enviar `X-Unit-Id` com UUID ou `all`, conforme a operação. Sem cabeçalho, o contexto operacional é a unidade de origem e o painel administrativo usa visão consolidada.

| Método e rota | Entrada principal | Saída ou efeito |
| --- | --- | --- |
| `GET /health` | Pública | `{ok:true}` após consulta simples ao banco. |
| `POST /login` | `email`, `password` | Cookie de sessão e `{ok:true}`. |
| `GET /me` | Sessão | Identidade, perfil e unidade de contexto. |
| `POST /logout` | `{}` | Revoga a sessão atual. |
| `POST /password` | `current`, `password` | Troca senha e revoga sessões do usuário. |
| `GET /units` | Sessão | Lista de unidades disponíveis ao perfil. |
| `POST /units` | `name` | Cadastra unidade, retorna `201` com `id` e `name`. |
| `GET /dashboard` | Escopo | `scope` e resumos em `units`. |
| `GET /dashboard/details/:kind` | `notes`, `pieces`, `open` ou `locations`. Query `page`, `search`, `unit`. | `rows`, `total`, `page`, `limit`, `scope`. Até 50 por página. |
| `GET /state` | Query opcional `locations=omit` | `batches`, `items`, `locations`, `labels`. |
| `GET /locations` | Query `offset` | `rows` e `next`. Até 5.000 linhas por página e limite adicional por tamanho. |
| `POST /import/xml` | `files` com `{name,content}` e `name` opcional para o lote | `{ok:true,batch}`. |
| `PATCH /items/:id` | `counted`, `previous` | Atualiza a quantidade conferida. Use strings decimais para preservar precisão no cliente. |
| `PATCH /batches/:id` | `status` como `open` ou `closed` | Altera o estado do lote. |
| `POST /locations` | `code`, `message`, `enabled` | Cria ou atualiza alocação. `enabled` é verdadeiro quando omitido. |
| `POST /import/:kind` | `locations` ou `labels`. `content` com texto ou, para `locations`, `compressed` em Base64. | `{ok:true,count}`. A contagem representa registros lidos. |
| `POST /labels` | `code`, `description`, `location` | Adiciona etiqueta à lista. |
| `DELETE /labels/:id` | ID na URL | Remove etiqueta correspondente no escopo da unidade. |
| `GET /export/:kind` | `conference` ou `locations` | Download CSV. |
| `GET /users` | Administrador | Lista equipe conforme perfil. |
| `POST /users` | `email`, `password`, `role`, `unit_id` opcional | Cadastra conta. |
| `PATCH /users/:id` | `active` booleano | Altera status e revoga sessões da conta alvo. |
| `GET /audit` | Administrador | Até 200 registros, do mais recente para o mais antigo. |

Erros têm o formato `{error:"mensagem"}`. `400` indica entrada ou contexto inválido, `401` sessão ou credencial inválida, `403` permissão ou origem negada, `404` recurso ou rota ausente, `409` conflito, `413` corpo grande, `415` tipo de mídia inválido, `429` limite de login, `500` falha no servidor e `503` importação bloqueada durante proteção de identificadores legados.

## 8. Requisitos não funcionais e segurança

| ID | Área | Implementação e validação |
| --- | --- | --- |
| RNF-01 | Identidade | Scrypt com salt, senha de 12 a 256 caracteres, sessão de 8 horas e cookie `HttpOnly`, `SameSite=Lax` e `Secure` em produção. Limite de 10 tentativas por e-mail em uma janela de 15 minutos. |
| RNF-02 | Autorização | Backend valida perfil e unidade, inclusive em requisições diretas. RLS habilitado e schema privado. A política do papel técnico permite acesso às tabelas para o backend. O recorte por filial é aplicado pela API. |
| RNF-03 | Proteção fiscal | Identidade da NF-e protegida com HMAC-SHA-256 e chave estável de 32 bytes. TLS com validação do certificado para hosts Supabase. Chaves, senhas e conexão ficam no ambiente do servidor. |
| RNF-04 | Consistência e concorrência | Importação atômica e duplicidade por filial. Contagem com verificação de valor anterior. Impressão é uma operação posterior, com reenvio explícito em caso de falha. |
| RNF-05 | Usabilidade | Interface responsiva, entrada por teclado/leitor, feedback de erros e atalhos Enter/Tab no fluxo de leitura. Cobertura de layout mobile no E2E. Auditoria formal de acessibilidade permanece pendente. |
| RNF-06 | Capacidade | Importações têm limites de tamanho e linhas. Alocações e detalhes do painel paginam. Teste local cobre 100.000 alocações. Valores de latência, concorrência e SLA precisam de homologação com volume real. |
| RNF-07 | Segurança da impressão | Conector restrito ao loopback, valida origem e host, usa aprovação local e token para operações protegidas e recebe dados estruturados de etiqueta. Impressoras virtuais comuns são filtradas. |
| RNF-08 | Recuperação e observabilidade | Health check do banco, logs técnicos resumidos e trilha das ações auditadas. RPO, RTO, alertas, retenção e frequência de testes de restauração estão pendentes de definição operacional. |

## 9. Ambiente, implantação e manutenção

### Ambiente local com banco persistente

1. Instale Node.js 24 e npm. Execute `npm ci` na raiz.
2. Prepare um banco de desenvolvimento. Para base vazia, aplique [schema.sql](supabase/schema.sql) e [runtime-role.sql](supabase/runtime-role.sql) com a credencial administrativa. O script cria `conferencia_backend` como `NOLOGIN`. Habilite o login e defina a senha do papel separadamente por meio do procedimento administrativo do ambiente.
3. Use `.env.example` como modelo de `.env`. Configure `DATABASE_URL` com o papel de runtime e a conexão do ambiente. No Supabase, a configuração do projeto usa o transaction pooler. Informe `DATABASE_CA_CERT` quando necessário.
4. Defina `NFE_IDENTITY_HMAC_KEY` com 64 caracteres hexadecimais aleatórios. Preserve a mesma chave nos serviços que acessam aquele banco e nas restaurações correspondentes.
5. Em banco novo, inicialize a unidade e a conta informando `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `UNIT_NAME` e executando `npm run db:init`. O comando cria um `admin` local e recusa sobrescrever usuário existente. Para o primeiro administrador geral, adapte o e-mail no [script de promoção auditada](scripts/promote-global-admin.sql) e aplique com conta administrativa à conta ativa designada. Retire a senha inicial do ambiente depois do cadastro.
6. Execute `npm run db:check` e `npm run dev`. Acesse `http://localhost:3000`, ou a porta configurada em `PORT`. Use `APP_URL` compatível com a origem de acesso.

Para rodar os testes sem conectar ao banco persistente, use `npm test` e a suíte E2E. O modo `TEST_DB=1` destina-se ao banco em memória dos testes. Os scripts de teste definem essa configuração internamente.

### Vercel e mudanças de banco

- O `vercel.json` define build `npm run check`, saída `public`, redirecionamento interno de `/api/*` para a função `api/index.js` e duração máxima configurada de 60 segundos. A instalação usa `npm ci` e o `package.json` declara Node.js 24. A raiz, `index.html` e `version.json` têm cache desabilitado na configuração.
- Configure `DATABASE_URL`, `DATABASE_CA_CERT` quando necessário, `APP_URL` e `NFE_IDENTITY_HMAC_KEY` no ambiente correspondente. Use bancos separados para Preview e Production. O runtime do banco remoto pressupõe schema provisionado e não aplica DDL no startup.
- Use uma conta administrativa para SQL e uma conta de runtime para a aplicação. Em base existente, confira a migração de [perfil geral](supabase/migrations/20261112202705_global_administrator.sql) conforme o estado de implantação.
- Para identificadores fiscais legados, execute `npm run db:protect-nfe-identities` com a mesma chave do backend. O processo preserva número e itens da NF e pode ser repetido com a mesma chave. Durante a transição, a API bloqueia novas importações nas unidades que ainda contêm identificadores antigos.
- Ao publicar uma mudança de frontend, mantenha alinhados o manifesto `public/version.json` e a versão esperada no frontend. Valide uma sessão que estava aberta antes da publicação e o carregamento após atualizar.
- A checagem de publicação deve cobrir health, login, escopo entre filiais, um lote sintético, exportação e impressão na estação de teste. Para rollback, considere compatibilidade do código anterior com as migrações já aplicadas.

### Diagnóstico operacional

| Sintoma | Verificação |
| --- | --- |
| Health falha ou API retorna `500` | Verifique conexão, CA, papel e schema. `npm run db:check` valida conexão, leitura e RLS nas 10 tabelas. Para falha durante importação de NF-e, confira também o formato da chave HMAC e os logs. |
| `403` ao salvar ou resposta pedindo filial | Confira a unidade selecionada, o perfil e a origem em `APP_URL`. Administrador local escreve apenas na unidade de origem. |
| `409` ao contar | Recarregue e confira se outro operador alterou a linha ou se o lote foi concluído. |
| XML rejeitado | Confira formato, tamanho, protocolo declarado e duplicidade dentro da unidade. Corrija o lote antes de reenviar. |
| Código não reconhecido | Confira lote, identificadores na NF e sufixo do leitor. Em ambiguidade, ajuste manualmente a linha adequada. |
| Conector indisponível | Verifique execução no perfil Windows atual, acesso local no navegador, pareamento e driver. A opção de impressão do navegador permanece disponível. |
| Contagem salva sem etiqueta | Confira habilitação por código, modo automático, destino, fila do Windows e mídia. Reimprima sem repetir a contagem. |

## 10. Verificação e homologação

```powershell
npm run check
npm test
node node_modules/@playwright/test/cli.js test --workers=1
```

O E2E usa Chrome por padrão, servidor de teste na porta 3101 e banco em memória. `PLAYWRIGHT_CHANNEL` permite selecionar o canal do navegador. Os testes de impressão usam simulação do driver ou do endpoint local.

**Resultado da revisão local.** `npm run check` passou e `npm test` concluiu 16 de 16 testes. Na execução completa do Playwright, passaram 5 de 7. O cenário de impressão pelo destino anterior do navegador atingiu o tempo limite antes de imprimir. A repetição isolada mostrou que o teste tentou preencher o formulário de etiquetas enquanto o campo estava oculto e desabilitado. O cenário de recebimento completo e layout mobile falhou na espera pelo estado inicial vazio. Na execução isolada do recebimento, o estado inicial vazio apareceu, mas o produto de exemplo não ficou visível após a seleção do XML. A homologação desses dois cenários continua pendente.

| Cobertura | Evidência no repositório |
| --- | --- |
| RF-01 a RF-04, RF-07, RF-09, RF-11, RF-13 e RF-15 | [Testes de sistema e API](tests/system.test.js). |
| RF-06, RF-08 e RF-12 | [Leitura de códigos](tests/barcode.test.js), [conector local](tests/print-agent.test.js) e [fluxos E2E](e2e/workflow.spec.js). |
| RF-02, RF-03, RF-05, RF-10 e RF-13 | [Fluxos E2E](e2e/workflow.spec.js) e [testes de sistema](tests/system.test.js). |
| RF-11 e RNF-06 | [Limites do CSV](tests/csv-limits.test.js) e [importação paginada de 100.000 registros](tests/system.test.js). |
| RF-14 e RF-17 | [Painel](tests/dashboard.test.js) e [atualização no navegador](e2e/update-banner.spec.js). |
| RF-16 | Revisão das rotas de auditoria e das gravações em [src/app.js](src/app.js). |

### Pendências de homologação e decisões operacionais

| Ponto | Evidência de aceite esperada |
| --- | --- |
| Leitor físico e etiquetas Mercedes | Capturar o payload real, confirmar sufixo e espaços, comparar peça e quantidade no lote e validar leitura em sequência. |
| Impressão física por filial | Validar driver, mídia 100 × 25 mm, orientação, legibilidade e contagem de etiquetas em cada modelo de equipamento. |
| Recebimento com volume real | Exercitar lotes de pico, concorrência de operadores e exportações grandes com medição de latência e erros. |
| Controle de divergências | Definir quem revisa, quando concluir com saldo e como registrar a tratativa junto à operação de estoque. |
| Recuperação | Restaurar backup em ambiente isolado e verificar notas, deduplicação HMAC, alocações, usuários e auditoria. Definir RPO e RTO. |
| Retenção e suporte | Definir política de retenção e descarte, responsáveis por suporte de estação e banco, e metas de disponibilidade. |
| Acessibilidade | Validar navegação por teclado, leitores de tela e contraste nas telas da operação. |

## Impressão pelo celular em todas as empresas

Nas filiais da Ingá, Jumasa e MAG Paraná, um administrador configura a estação no PC e os operadores de NF podem imprimir pelo celular. O perfil exclusivo de estoque não participa. Use o conector Windows v5. A Ingá utiliza etiqueta Mercedes-Benz de 100 × 25 mm, a Jumasa permite ajustar o tamanho no celular e a MAG Paraná usa 50 × 30 mm com opção de rolo em branco ou pré-impresso. A leitura envia uma etiqueta por bip válido, mesmo quando a etiqueta de origem indica várias unidades. Para homologar, Marco e a conta admin@conferencia.local usam a NF 900456 em Demonstração • MAG Paraná. A fila pertence à filial e só aceita uma estação ativa por vez. O QR Code aponta para a estação e exige login com uma conta autorizada na filial. Ele se renova a cada quatro minutos e vale cinco minutos. O vínculo dura até o fim da sessão ou a desativação da estação. Os demais fluxos continuam usando o navegador no computador.

1. No Windows do recebimento, cadastre a térmica com o papel da empresa e desative diálogos interativos do driver. Instale o Node.js 24 x64 na pasta padrão e execute Conferente-Windows.msi no perfil que ficará conectado. No menu Iniciar, abra Conferente - Impressão pelo celular a cada login no Windows e mantenha a janela minimizada. O MSI instala os arquivos em %LOCALAPPDATA%\ConferenteMobile. Se o conector v5 anterior estiver ativo, evite iniciar uma segunda cópia.
2. Abra a filial desejada no PC, clique em **Buscar impressoras neste PC**, autorize o conector local, selecione a térmica e clique em **Vincular impressora**. Aguarde **Estação online**.
3. No celular, leia o QR com a câmera do aparelho no painel do PC e faça login no navegador que abriu o link. Confira o nome da impressora, o tipo de rolo e a opção **Imprimir a cada bip pelo PC**. Bipe uma peça com alocação ativa na NF da filial. O navegador do PC pode estar fechado. O Windows precisa continuar com o usuário conectado, o conector ativo e a suspensão desabilitada durante o uso.
4. Confira o papel. **Aceita pelo Windows** indica que o spooler recebeu o trabalho. O estado físico depende do driver. Quando o conector fica offline, as etiquetas aguardam na fila. Em caso de falha ou ausência de confirmação, confira a saída antes de usar **Reimprimir**.
5. **Desvincular estação** revoga a autorização e cancela os trabalhos pendentes. Trabalhos já enviados podem sair. Reiniciar a contagem da NF não apaga a fila.

Em bancos existentes, aplique as migrações 20261221000100_mag_print_station.sql e 20261221000200_mag_print_links.sql antes de publicar. A estação consulta a fila via HTTPS de saída, sem abrir portas na rede da filial. O conector ouve somente no endereço de loopback. O arquivo settings.json na pasta do conector é privado e contém os dados de autorização do PC.

## Central sem conector na Demonstração MAG Paraná

No Windows, a TI deve configurar o Microsoft Edge 144 ou superior com a política SilentPrintingEnabled e a térmica padrão de 50 × 30 mm. A política abrange o Edge inteiro. Use o Chrome para a conferência convencional. O Conferente não altera a política nem seleciona impressoras do Windows.

1. Marco ou o administrador entra no Conferente pelo Edge e seleciona Demonstração • MAG Paraná. Na Central de impressão pelo celular, abre a central do Edge. Cada filial permite uma estação ativa. Desvincular outra estação cancela pedidos pendentes.
2. Faça o teste inicial sem alterar a contagem. Só confirme a ativação se a etiqueta sair sem cliques. Se aparecer diálogo, peça à TI para verificar edge://policy e o driver.
3. Deixe a janela da central aberta e ativa. Leia o QR com o celular e mantenha marcada a impressão automática. Não há confirmação por etiqueta. A autenticação do usuário continua obrigatória. Os dados de pareamento ficam vinculados à conta, ao navegador e à estação por até um ano. A limpeza de cookies, mudança de navegador ou desvinculação exige novo pareamento.
4. O Edge recebe trabalhos pela internet. O estado de envio não comprova a saída física. Em caso de falha, confira o papel antes de pedir nova via. Para suspender o atendimento, use Pausar. Para revogar o acesso, desvincule no Conferente. O conector Windows segue como alternativa.
