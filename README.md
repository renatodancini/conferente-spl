# Conferência — Node.js, Supabase e Vercel

A [documentação do projeto e do sistema](DOCUMENTACAO.md) reúne o escopo, os requisitos, os fluxos operacionais, a arquitetura, a API e os critérios de homologação.

Recebimento de NF-e, conferência de peças por leitor, alocações por unidade e etiquetas retangulares de **100 × 25 mm**.

Produção: https://conferencia-jade.vercel.app. Supabase: projeto `Conferencia`, referência `ndizpgsdsuljsuatpoai`, schema privado `conferencia`.

## Execução local e banco

Defina `NFE_IDENTITY_HMAC_KEY` com 32 bytes aleatórios em hexadecimal para importar NF-e. Preserve a mesma chave em todos os ambientes que acessam o mesmo banco e nas restaurações. Em bancos com notas já importadas, use `npm run db:protect-nfe-identities` com a mesma chave do backend para substituir os identificadores antigos. A migração mantém o número e os itens das notas e pode ser repetida com segurança.

Requer Node.js 24, npm e PostgreSQL do Supabase. Copie `.env.example` para `.env` e configure `DATABASE_URL`, `DATABASE_CA_CERT` quando necessário e `APP_URL=http://localhost:3000`.

```powershell
npm install
npm run db:check
npm run dev
```

Para banco vazio, execute `supabase/schema.sql` e `supabase/runtime-role.sql` com uma credencial administrativa. Configure separadamente a senha do papel `conferencia_backend` e rode `npm run db:init` com `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ caracteres) e `UNIT_NAME`. O comando recusa substituir usuário existente. Remova a senha inicial do ambiente depois de cadastrar o administrador.

O runtime usa transaction pooler e TLS com verificação de certificado, sem desativar a validação SSL. Não faz DDL no banco remoto. O `.env` é ignorado pelo Git. Nunca publique a senha do banco ou o token da CLI. O banco mantém RLS e políticas restritas ao papel do backend; `anon` e `authenticated` não acessam o schema.

## Impressão pelo navegador

A impressão é iniciada no Conferente pelo computador. Escolha a impressora térmica na janela do navegador, com papel de 100 × 25 mm, escala de 100%, sem margens, cabeçalhos ou rodapés. Cada etiqueta ocupa uma página. Em Equipe e auditoria, use Imprimir etiqueta de teste. A aplicação não exige instalação de conector, Node.js ou pareamento para imprimir.

A etiqueta nativa usa papel customizado de aproximadamente 100 × 25 mm (unidades de centésimos de polegada), com código, descrição, marca e alocação. A mídia, orientação e dimensões precisam ser homologadas no equipamento. A renderização nativa foi validada em PNG, sem impressão física no equipamento térmico da operação.

## Quantidade conferida e número de etiquetas

A quantidade de peças vem do código lido, não da NF e nem da quantidade de etiquetas escolhida.

**Padrão Mercedes fornecido pela operação:** letra `A`, dois espaços, número da peça, oito espaços, quantidade com vírgula e duas casas. Exemplo exato: `A  0009973612        00005,00`. Essa leitura identifica a peça `A  0009973612` e contabiliza **5 unidades**. Os zeros do número da peça são preservados. A extração da quantidade ocorre antes da normalização dos espaços. O exemplo também foi testado pela leitura global com escolha independente do número de etiquetas.

- Código simples da peça ou GTIN: 1 peça.
- Código VDA composto com identificadores `P` (peça) e `Q` (quantidade): soma a quantidade informada em `Q`. Aceita separadores GS/RS/EOT e substituições por `@`, `|` ou `;`. Exemplo de teste: `@PA9584620296@Q5@` soma **5 peças**.
- Quantidade lida diferente de 1: abre uma janela central para escolher **1 a 500 etiquetas**. Enter confirma e continua a conferência e a impressão. Escolher 2 etiquetas para `Q5` soma 5 peças e imprime 2 etiquetas.
- Cancelar a janela não altera a contagem nem imprime. Se a leitura ultrapassar o saldo, a janela informa a quantidade prevista, já conferida e o novo total. O operador confirma explicitamente **Confirmar divergência e imprimir** para registrar a quantidade efetivamente lida, preservando a quantidade original da NF. Leituras de item já totalmente conferido continuam bloqueadas para evitar bip repetido.
- A quantidade mantém precisão de até 6 casas no banco; a tela mostra 2 casas decimais. As setas alteram uma unidade inteira.

Referências: [Mercedes-Benz, identificadores P/Q](https://docmaster.supplier.mercedes-benz.com/DMPublic/en/doc/DBL_8030.2024-06.EN.pdf), [API de impressão Windows](https://learn.microsoft.com/dotnet/api/system.drawing.printing). Existem diferentes etiquetas Mercedes. Compatibilidade com VDA P/Q não garante todos os códigos proprietários de reposição. Código desconhecido ou quantidade isolada sem peça é bloqueado; não é adivinhado. Ainda é necessário homologar um payload real do leitor da operação.

## Leitura sem foco

Na página **ativa**, sequências rápidas de leitores USB que emulam teclado e finalizam com Enter ou Tab são capturadas mesmo fora do campo, inclusive sobre a busca, cuja edição anterior é preservada. Login, e-mail, senha e janelas abertas não são interceptados. Não funciona com a aba em segundo plano. Leitores muito lentos ou sem finalizador precisam de configuração/homologação.

A comparação ignora espaços e diferenças entre maiúsculas: `A9584620296` encontra `A  9584620296`. Mantém zeros e os códigos originais no banco. Um prefixo identificador `P` é aceito quando o código completo não coincide com nenhum item. Se houver correspondências ambíguas entre linhas, bloqueia a leitura. Uma única conferência aberta é selecionada automaticamente; com várias, o operador escolhe.

## Alocação, usuários e dados

Se faltar alocação na conferência, o cadastro abre. Salvar grava no Supabase por unidade (GTIN, ou código interno se não houver GTIN), habilita impressão e continua o mesmo bip. Cancelar não altera a contagem. A alocação permanece após recarga e é reutilizada.

A contagem é salva antes de abrir a impressão. O navegador não informa se houve impressão física ou cancelamento. Use Reimprimir última etiqueta se necessário.

Perfis: operador, administrador da unidade e administrador geral (`superadmin`). O perfil geral cadastra unidades e usuários e opera em todas as unidades. Demais perfis ficam restritos à sua unidade no servidor. Somente o perfil geral cria outros administradores gerais. Autenticação é própria, com scrypt, cookie HttpOnly, sessão de 8 horas, limite de tentativas e invalidação em logout/troca de senha/desativação. Operações administrativas e de conferência têm auditoria.

NF-e 4.00: XML `NFe` ou `nfeProc`, até 30 arquivos, 2,5 MB somados no frontend e 5.000 itens. Duplicidade ou arquivo inválido desfaz o envio inteiro. Não valida XSD, assinatura ou situação na SEFAZ. Exemplos em `samples/` são sintéticos.

CSV de alocações: `barcode_code;custom_message`. CSV de etiquetas: `codigo;descricao;alocacao`. Aceita UTF-8, BOM, aspas, vírgula ou ponto-e-vírgula e até 100.000 linhas de alocações ou 5.000 linhas de etiquetas. Gravação atômica; alocações existentes são atualizadas, com última ocorrência prevalecendo no CSV. Exportação protege fórmulas com apóstrofo, mantido em eventual reimportação.

## Deploy e verificação

Vercel: framework Other, Node.js 24, `npm ci`, build `npm run check`, saída `public`, API em `api/index.js`. Configure `DATABASE_URL`, `DATABASE_CA_CERT` e `APP_URL` por ambiente. Não use o mesmo banco em Preview e Production. A função não usa disco para persistência dos dados da aplicação.

```powershell
npm run check
npm test
node node_modules/@playwright/test/cli.js test --workers=1
```

Testes de API usam PostgreSQL embutido em memória. Testes do conector usam um driver simulado, sem imprimir. Testes de navegador simulam o endpoint local e verificam leitura global, quantidade P/Q, quantidade independente de etiquetas, Enter, cadastro de alocação, escolha/troca de impressora e ausência de `window.print`. O teste usa porta 3101; a demonstração antiga na 3100 é independente.

Pendências operacionais: payload real Mercedes, homologação do leitor físico, driver/mídia térmica, impressão física, volumes reais, retenção de auditoria e testes de backup/restauração.

## Conferência pelo celular

Abra o sistema por HTTPS, entre na filial, selecione uma conferência aberta e toque em **Ler com a câmera**. Autorize a câmera e centralize uma etiqueta de cada vez. Cada abertura captura um código. Confira a quantidade e eventuais divergências antes de confirmar. A leitura usa o mesmo interpretador Mercedes-Benz do leitor físico. A imagem é processada no próprio navegador. A gravação da contagem exige conexão com o servidor.

Em dispositivos móveis e janelas de até 760 px, a interface é exclusiva para conferência. Importe a NF-e, cadastre as alocações e imprima as etiquetas no computador. No celular, as leituras são salvas mesmo sem alocação e não acionam impressoras. A identificação do modo móvel pelo navegador não substitui as permissões de usuário. A instalação pelo menu do navegador, quando disponível, cria um atalho com janela própria. A versão móvel não inclui um conector de impressão Android.

O teste em e2e/camera.spec.js usa vídeo simulado com Data Matrix gerado para o exemplo Mercedes. Para homologação, compare a peça e a quantidade da etiqueta física com a leitura do coletor em uma conferência de teste. Verifique foco, reflexos, cancelamento e permissão de câmera.

O leitor é carregado sob demanda. Ao atualizar @zxing/browser, copie o arquivo umd/zxing-browser.min.js da dependência para public/vendor e atualize as licenças correspondentes.

## Empresa e fabricante

A filial é vinculada a uma empresa. A conta recebe a empresa da filial selecionada no cadastro. A migração supabase/migrations/20261217000100_company.sql deve ser aplicada pelo proprietário da tabela antes da publicação. Ela atribui INGA às filiais existentes. Revise esse cadastro antes de liberar usuários de outras empresas.

1. Em Administração geral, escolha a empresa e cadastre a filial. Nomes iguais podem existir em empresas diferentes.
2. No cadastro do usuário, selecione empresa e filial. Para transferir um operador ou administrador de unidade, use Alterar empresa. Essa ação encerra as sessões da conta. O histórico fica na filial anterior.
3. Ingá Veículos utiliza Mercedes-Benz. MagParaná e Jumasa utilizam Massey Ferguson. Os relatórios gerais e a operação são separados por empresa. A administração geral mantém o catálogo de filiais e usuários para fins cadastrais.
4. A regra Massey compara a leitura inteira com cProd da NF, preserva zeros e soma uma unidade. Não consulta cEAN para substituir o código da peça. Excedentes exigem confirmação de administrador. A empresa determina a marca da NF importada. Não há validação externa do fabricante ou do destinatário pelo CNPJ.
5. No PC, em Etiquetas, configure a mídia de 80 a 120 mm de largura e 25 a 70 mm de altura por computador e filial. O padrão Massey é 100 × 25 mm, igual ao da Mercedes-Benz. Ajuste também o driver da impressora. A data é a entrada da NF no sistema. Uma etiqueta avulsa sem vínculo inequívoco com a NF exibe traços nos campos ausentes.
6. A impressão das duas marcas utiliza o navegador. O símbolo monocromático utiliza o arquivo oficial https://www.masseyferguson.com/content/dam/public/masseyfergusonglobal/markets/en/logos/MF-logo-Header.png.
7. Use Visualizar modelo e Verificar sem contar para testar a etiqueta impressa. Compare o resultado do coletor com a peça e confira o tamanho físico da mídia. A validação automática dos arquivos não substitui esse teste.
