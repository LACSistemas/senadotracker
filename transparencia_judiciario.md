# Cívica — Mapa nacional dos Portais de Transparência dos 27 Tribunais de Justiça

**Data da investigação:** 08/11/2026  
**Abrangência:** 26 Tribunais de Justiça estaduais + Tribunal de Justiça do Distrito Federal e dos Territórios (TJDFT). **Não** inclui TRFs, TRTs, TREs, TJs militares, STJ, STF ou CNJ como unidades de despesa do universo principal.  
**Objetivo:** localizar as fontes públicas que permitem construir, por tribunal, competência, pessoa, vínculo, fornecedor, contrato e categoria, o demonstrativo **de onde vem o dinheiro, com o que foi comprometido, o que foi efetivamente pago e quem recebeu**.

> **Estado real do trabalho:** levantamento documental das fontes, menus, consultas e anexos, **não uma coleta integral ou auditoria dos valores de 2026**. Há documentação direta e evidências de funcionalidades em vários tribunais; em outros, somente o endereço institucional foi identificado. Os rótulos abaixo não significam que uma API foi testada, que todos os exercícios estão completos, nem que os arquivos foram baixados. Não preencher lacunas com números inventados ou com zeros.

---

## 1. Resposta objetiva: o que é possível extrair?

| Pergunta do cidadão | Fonte primária a consultar | Colunas/dimensões úteis | Limitação comum |
|---|---|---|---|
| Quanto o TJ gastou no mês/ano? | Anexo I e Anexo II da Res. CNJ 102/2009; execução orçamentária | órgão, unidade, exercício, competência, natureza, categoria, valor | anexo agregado não é razão de pagamentos individualizados |
| Quanto é gasto com pessoal? | Anexo I, folha Anexo VIII e demonstrativos fiscais | pessoal ativo, inativos, pensões, encargos, auxílios, indenizações, terceirização | conceitos de `despesa com pessoal` não são iguais nas três fontes |
| Quantas pessoas trabalham lá? | Anexos IV a VII; Tabela de Lotação de Pessoal (TLP); painel MPM/CNJ | ativos, cargos vagos/ocupados, magistrados, servidores, comissionados, cedidos, requisitados, terceirizados, estagiários | **cargos não são pessoas**; terceirizados não integram automaticamente o quadro próprio |
| Quanto ganha **cada** funcionário? | Anexo VIII, folha nominal, às vezes painel próprio | nome, matrícula **quando publicável**, cargo, lotação, competência, remuneração-base, gratificações, indenizações, total bruto, descontos públicos, líquido divulgado | nem toda remuneração se resume a salário-base; exportação nominal pode exigir consulta e CAPTCHA |
| Qual fornecedor recebeu? | Pagamentos por fornecedor/favorecido, liquidações e empenhos | razão social, CNPJ público, nota de empenho, objeto, data e valor liquidado/pago | **valor contratado não é valor pago** |
| Gastos com TI, limpeza, vigilância, obras etc.? | empenhos, elementos de despesa, contratos, licitações e pagamentos | natureza/elemento/subelemento, objeto, contrato, fornecedor, unidade, fonte | classificação apenas pela natureza contábil gera falsos positivos |
| Onde estão as pessoas? | Anexo V, TLP, lotação nominal | 1º grau, 2º grau, secretaria, comarca, unidade judiciária, cargo | algumas fontes só trazem a lotação administrativa atual |
| Quanto custam contratos e quais as entregas? | contratos, aditivos, atas, fiscalização, PNCP | modalidade, vigência, objeto, valor global, reajustes, aditivos, fornecedor e execução financeira | nem todo contrato é nacionalmente localizado no PNCP; conferir no órgão |
| Pagamentos retroativos/passivos funcionais? | passivos do TJ e Resolução CNJ 677/2026 | saldo reconhecido, parcelas, categoria, órgão, situação de quitação | **portal nacional de passivos prevê apresentação agregada, sem identificação nominal** |

### Regras dos anexos CNJ

A [Resolução CNJ 102/2009](https://atos.cnj.jus.br/atos/detalhar/69) e o [índice oficial dos anexos](https://www.cnj.jus.br/apresentacao-5/) estabelecem a principal taxonomia:

- **I — Despesas, repasses e receitas:** despesas com pessoal ativo, inativos, encargos, custeio, investimentos, receitas e transferências, conforme o layout publicado.
- **II — Acompanhamento da execução orçamentária:** dotação, movimentação e execução, com detalhamento variável por unidade.
- **III — Estrutura remuneratória:** *tabela do cargo*, e **não** valor individual efetivamente pago.
- **IV — Quantitativos de cargos/funções:** providos, vagos, composição por carreira e cargos comissionados; subdivisões variam por tribunal.
- **V — Membros e agentes públicos:** identidade funcional, vínculo, cargo/lotação conforme o layout; fonte para **quadro próprio e magistratura**.
- **VI — Empregados de empresas terceirizadas:** empregados das contratadas em exercício no órgão; **não** confundir com servidores públicos.
- **VII — Pessoas externas ao quadro próprio:** cedidos, requisitados e outras situações previstas no layout.
- **VIII — Folha de pagamento:** remuneração nominal por mês, **componentes** dos créditos e deduções publicáveis.

Fontes CNJ complementares: [Resolução 215/2015](https://atos.cnj.jus.br/atos/detalhar/2236), [índice nacional de páginas de remuneração de magistrados](https://www.cnj.jus.br/pagina-de-remuneracao-nos-sites-dos-tribunais/), [painel de remuneração de magistrados](https://www.cnj.jus.br/transparencia-cnj/remuneracao-dos-magistrados/), [painéis do CNJ, incluindo Justiça em Números e Pessoal/MPM](https://www.cnj.jus.br/paineis-cnj/), [Resolução 677/2026 — passivos funcionais](https://atos.cnj.jus.br/atos/detalhar/6883) e [explicação do CNJ sobre divulgação agregada dos passivos](https://www.cnj.jus.br/judiciario-tera-portal-unificado-para-consulta-de-despesas-de-pessoal-pendentes-de-quitacao/).

**Observação:** o CNJ tem fontes **padronizadas, principalmente de agregados e magistrados**; não substituir a folha individual de **todos os servidores** dos TJs por uma base que só contenha magistrados.

---

## 2. Matriz nacional — onde estão as fontes e até que nível a descoberta chegou

**Legenda de evidência:**
- **D** = fonte temática específica/documentação ou funcionalidade identificada diretamente em página do tribunal; **não quer dizer download de dados testado**.
- **I** = portal/índice institucional e categoria localizada, mas rota direta, cobertura ou extração pendentes.
- **V** = entrada institucional encontrada, mas capacidade granular **a validar**; não tratar como demonstrada.

**Colunas:** **FIN** orçamento e despesas; **PES** quantitativos, carreira e terceirizados; **FOL** remuneração individual; **FOR** fornecedores/contratos e pagamentos; **CAT** classificação TI/obras/serviços por detalhe transacional.

| UF | Tribunal | FIN | PES | FOL | FOR | CAT | Porta principal |
|---|---|:--:|:--:|:--:|:--:|:--:|---|
| AC | TJAC | D | D | D | I | I | [Portal/Res. 102](https://www.tjac.jus.br/transparencia/resolucao-102/) |
| AL | TJAL | D | D | D | D | I | [Anexos e transparência](https://aceco.tjal.jus.br/?pag=TransparenciaTJAL%2FAnexoI) |
| AP | TJAP | D | D | I | D | I | [Portal](https://www.tjap.jus.br/portal/transparencia.html) |
| AM | TJAM | D | D | D | I | I | [Gestão orçamentária](https://www.tjam.jus.br/index.php/transparencia/gestao-orcamentaria) |
| BA | TJBA | D | D | D | D | D | [Despesas detalhadas](https://www.tjba.jus.br/transparencia/informacoes-pormenorizadas-das-despesas/) |
| CE | TJCE | D | D | D | D | I | [Dados abertos/API](https://www.tjce.jus.br/transparencia/dados-abertos/) |
| DF | TJDFT | D | D | D | D | D | [Gestão orçamentária](https://www.tjdft.jus.br/transparencia/gestao-orcamentaria) |
| ES | TJES | D | D | D | D | D | [Execução e pagamentos](https://www.tjes.jus.br/portal-transparencia/quadros-de-detalhamento-de-despesas-resolucao-cnj-no-1952014/) |
| GO | TJGO | D | D | D | D | D | [Portal administrativo](https://transparencia-adm.tjgo.jus.br/) |
| MA | TJMA | D | D | D | I | I | [Portal](https://www.tjma.jus.br/transparencia/portal) |
| MT | TJMT | D | D | D | D | D | [Transparência](https://www.tjmt.jus.br/paginas/transparencia-e-prestacao-contas) |
| MS | TJMS | V | V | V | V | V | [Índice de transparência](https://sti.tjms.jus.br/confluence/display/transparencia) |
| MG | TJMG | D | D | I | I | I | [Execução orçamentária](https://www8.tjmg.jus.br/transparencia/relatorios/execucaoOrcamentaria.jsf) |
| PA | TJPA | D | I | V | V | I | [Portal](https://apps.tjpa.jus.br/Transparencia/Index.aspx) |
| PB | TJPB | D | D | I | D | D | [Finanças](https://www.tjpb.jus.br/transparencia/financas/) |
| PR | TJPR | D | I | D | I | I | [Portal TJPR](https://portal.tjpr.jus.br/transparencia/AnexoI_3404_1.html) |
| PE | TJPE | D | D | D | D | I | [Gestão financeira](https://portal.tjpe.jus.br/web/transparencia/gestao-orcamentaria-e-financeira) |
| PI | TJPI | V | V | V | V | V | [Portal](https://transparencia.tjpi.jus.br/) |
| RJ | TJRJ | D | D | I | D | D | [Gestão financeira](https://www.tjrj.jus.br/pagina-inicial/portal-da-transparencia/gestao-orcamentaria-e-financeira) |
| RN | TJRN | V | V | V | V | V | [Portal](https://transparencia.tjrn.jus.br/) |
| RS | TJRS | I | I | I | I | V | [API de dados abertos](https://www.tjrs.jus.br/novo/api-de-dados-abertos/) |
| RO | TJRO | D | D | D | D | D | [eTransparente](https://etransparente.tjro.jus.br/) |
| RR | TJRR | D | D | D | I | I | [Gestão financeira](https://transparencia.tjrr.jus.br/index.php/nova-interface/eixo-vi-gestao-orcamentaria/eixo-vi-gestao-orcamentaria-2) |
| SC | TJSC | D | D | D | D | D | [Gestão financeira](https://www.tjsc.jus.br/web/transparencia/gestao-orcamentaria-e-financeira) |
| SP | TJSP | D | D | D | D | D | [Transparência CNJ](https://portal.tjsp.jus.br/CanaisComunicacao/Transparencia/ResCNJ215_Default) |
| SE | TJSE | D | D | D | I | I | [Transparência](https://www.tjse.jus.br/portal/centro-de-inteligencia-da-justica-estadual-de-sergipe-cijese/itemlist/category/50-transparencia) |
| TO | TJTO | D | I | I | I | I | [Portal](https://transparencia.tjto.jus.br/) |

**Leitura correta:** `I` e `V` **não** significam que o tribunal não publique os dados ou descumpra normas; significam apenas que **a investigação documental não confirmou a capacidade/rota**. `D` tampouco atesta um pipeline funcional. Os 27 TJs devem ter **mesmo esquema-alvo**, mas **conectores de origem próprios**.

---

## 3. Dossiês por tribunal — URLs, campos e limites

### 3.1 AC — TJAC — Acre

**Fontes:** [central Resolução 102](https://www.tjac.jus.br/transparencia/resolucao-102/); [indicadores de recursos humanos e despesas](https://www.tjac.jus.br/transparencia/estatistica/recursos-humanos-e-despesas-orcamentarias/); [relatórios em diversos formatos](https://webdev.tjac.jus.br/portal-da-transparencia/relatorio-diversos-formatos/).

- **Despesas:** Anexos I e II por competência; separação de pessoal ativo, inativos/pensões, encargos, custeio e investimentos; possíveis relatórios por órgão. É possível montar a composição financeira básica.
- **Pessoal:** Anexos III–VII e quadros de vagas/lotação; magistrados, servidores, terceirizados e pessoas fora do quadro próprio.
- **Quanto recebe cada pessoa:** Anexo VIII mensal nominal indicado no índice; buscar nome, cargo, lotação, vantagens e valores divulgados. Conferir se exportação está disponível na competência.
- **Fornecedores/TI:** consultar os relatórios de despesas, objeto, serviços e contratos; **não validada** uma descarga relacional de empenhos e pagamentos por CNPJ.
- **Cuidados:** não inferir fornecedor a partir do Anexo I agregado; testar competência 2026 e exportações.

### 3.2 AL — TJAL — Alagoas

**Fontes:** [transparência e Anexo I](https://aceco.tjal.jus.br/?pag=TransparenciaTJAL%2FAnexoI); [folha de pagamento](https://aceco.tjal.jus.br/?pag=TransparenciaTJAL%2FFolhaPagamento).

- **Despesas:** Anexos I/II e gestão orçamentária, com unidades/fundos do TJAL, incluindo FUNJURIS e outras contas indicadas no portal; separar unidade gestora e evitar dupla soma.
- **Pessoal:** tabelas de estrutura salarial, cargos providos/vagos, magistrados, servidores, terceirizados, cedidos/requisitados.
- **Folha nominal:** rota específica de folha de pagamento e Anexo VIII; capturar bruto, parcelas remuneratórias e indenizatórias, descontos publicáveis, líquido divulgado, cargo e lotação quando presentes.
- **Fornecedores:** relação de contratados, valores pagos e instrumentos contratuais identificada na navegação; cruzar CNPJ, contrato e pagamento.
- **Gastos temáticos:** classificação por objeto dos contratos e elemento de despesa ainda requer verificação.

### 3.3 AP — TJAP — Amapá

**Fontes:** [portal](https://www.tjap.jus.br/portal/transparencia.html); [gestão de pessoas](https://www.tjap.jus.br/portal/transparencia/gestao-pessoas.html); [estrutura remuneratória de servidores — Anexo III-a](https://sig.tjap.jus.br/cnj_control_anexoiiia/); [quadro de magistrados — Anexo IV-e](https://sig.tjap.jus.br/cnj_control_anexo_iv_e/); [contratos](https://sig.tjap.jus.br/grid_contratos_new_transp/grid_contratos_new_transp.php).

- **Despesas:** portal de gestão financeira e Anexos I/II; relacionar custeio, pessoal e investimentos mensalmente.
- **Pessoal:** estrutura de vencimentos, posições de magistrados, quadro de pessoal e terceirizados conforme os anexos.
- **Folha nominal:** localizar Anexo VIII por competência na gestão de pessoas; **a existência de III-a (tabela salarial) não comprova extração de salário individual**.
- **Fornecedores/contratos:** grade específica de contratos; examinar empresa, objeto, valor, vigência e aditivos; buscar execução paga separadamente.
- **Limitação:** algumas competências nos sistemas SIG apresentam ausência de registros ou resultados não indexados; validar sem presumir que sejam zero.

### 3.4 AM — TJAM — Amazonas

**Fontes:** [gestão orçamentária](https://www.tjam.jus.br/index.php/transparencia/gestao-orcamentaria); [gestão de pessoas e Anexo VIII](https://www.tjam.jus.br/index.php/transparencia/gestao-de-pessoas/anexo-viii?view=anexo1e2).

- **Despesas:** arquivos de gestão orçamentária/financeira, Anexos I/II, pessoal/custeio/investimentos.
- **Pessoal:** quadros e anexos III–VII com carreiras, magistrados e vínculos externos.
- **Salários:** seção de Anexo VIII com navegação por mês/ano; distinguir salário individual de tabela remuneratória.
- **Fornecedores e TI:** mapear se dados financeiros permitem credor, empenho e objeto em formato tabular. **Não foi confirmado um endpoint público específico.**
- **Cuidados:** consultar os fundos/unidades gestoras do TJAM separadamente quando houver.

### 3.5 BA — TJBA — Bahia

**Fontes:** [despesas pormenorizadas](https://www.tjba.jus.br/transparencia/informacoes-pormenorizadas-das-despesas/); [gestão orçamentária](https://www.tjba.jus.br/transparencia/gestao-orcamentaria/); [gestão de pessoas](https://www.tjba.jus.br/transparencia/gestao-de-pessoas/); [remuneração](https://www.tjba.jus.br/transparencia/gestao_de_pessoas/remuneracao/); [estrutura remuneratória](https://www.tjba.jus.br/transparencia/gestao_de_pessoas/estruturas-remuneratorias/); [distribuição da força de trabalho](https://www.tjba.jus.br/transparencia/gestao_de_pessoas/distribuicao-da-forca-de-trabalho-por-area-de-atuacao/).

- **Despesas:** Anexos I/II mensais e informações pormenorizadas; despesas por natureza, unidade e etapa conforme disponibilização.
- **Pessoal:** tabelas III–VII, TLP/distribuição por áreas de atuação, efetivos, funções comissionadas, magistrados, terceirizados e estagiários.
- **Remuneração individual:** rota nominal da folha; obter rubricas, bruto e líquido divulgado por competência (verificar período e formato).
- **Fornecedores:** área com contratados/valores pagos, licitações e contratos; ligar contratante, CNPJ, objeto e valor desembolsado.
- **Gastos temáticos:** cruzamento despesas pormenorizadas + contratos permite investigar informática, obras, limpeza, vigilância e locações; a categoria analítica depende do objeto.
- **Cuidados:** coexistência de URLs `gestao-de-pessoas` e `gestao_de_pessoas` (rotas distintas); validar redirects na coleta.

### 3.6 CE — TJCE — Ceará

**Fonte principal:** [documentação oficial da API de dados abertos](https://www.tjce.jus.br/transparencia/dados-abertos/).

- **Interface de coleta:** API REST documentada com parâmetros `area`, `anexo`, `data_inicio`, `data_fim`, `limite`; autenticação com **token público divulgado na própria documentação** no cabeçalho `Authorization: Bearer`. Consultar a página para URL-base e contrato atuais; não gravar token em código-fonte mesmo quando público.
- **Despesas e fornecedores (`area=gestao`):** anexos de despesas/execução (IDs de exemplo documentados: **69**, **72**) e pagamentos a fornecedores (**66**). Confirmar schema da resposta, filtros e paginação.
- **Pessoal (`area=remuneracao_pessoal`):** estrutura e quantitativos (p.ex. **87**, **90**, **96**, **99**, **108**, **111**, **114**); relação de membros e agentes públicos (**120**), terceirizados (**123**), externos (**126**).
- **Salário nominal:** Anexo VIII (**93**), especificado como detalhamento de folha **em valores brutos**, além de publicação de rubricas e vantagens em áreas próprias; cruzar com cargo e unidade.
- **Lotação e capacidade:** relação com função, lotação e carga horária (**38819**); TLP I/II/III (**135**, **138**, **141**); estagiários (**36088**), pensionistas (**3569**).
- **TI e outros setores:** combinar área financeira, fornecedor e objeto/contrato; não atribuir uma rubrica a TI apenas pelo departamento do fornecedor.
- **Nota técnica:** as IDs são da **documentação examinada**, não garantem que o mesmo payload exista em toda competência. Prioridade: prototipar e testar um mês de 2026, incluindo paginação, atualização e replay antes de coletar histórico.

### 3.7 DF — TJDFT — Distrito Federal e Territórios

**Fontes:** [gestão orçamentária](https://www.tjdft.jus.br/transparencia/gestao-orcamentaria); [despesas por nota de empenho](https://www.tjdft.jus.br/transparencia/gestao-orcamentaria/despesas_por_nota_de_empenho); [pagamento a fornecedores](https://www.tjdft.jus.br/transparencia/gestao-orcamentaria/pagamento-a-fornecedores); [gestão de pessoal](https://www.tjdft.jus.br/transparencia/pessoal); [folha de pagamento](https://www.tjdft.jus.br/transparencia/pessoal/folha-de-pagamento); [Tabela de Lotação de Pessoal](https://www.tjdft.jus.br/transparencia/pessoal/tabela-de-lotacao-de-pessoal).

- **Despesas:** consulta por **nota de empenho**, descrição de bem/serviço, credor e licitação; formatos identificados **CSV, XLSX e PDF** em fontes da transparência.
- **Pagamentos:** página específica para valores efetivamente pagos a fornecedores, distinguindo de empenho.
- **Pessoal:** Anexos III–VII, magistrados, servidores, terceirizados, requisitados, estagiários, distribuição TLP nominal; na TLP há formatos **CSV/Excel/PDF e JSON/API** conforme opção oferecida.
- **Salários:** folha nominal individualizada histórica, por competência, com cargos, lotação e rubricas remuneratórias; formatos exportáveis divulgados.
- **TI e demais gastos:** fornecedor + empenho + descrição/contrato viabilizam categorias TI, materiais, obras, vigilância, locações etc.
- **Cuidados:** **TJDFT tem orçamento da União**, não deve entrar em soma de orçamentos estaduais como se fosse unidade de governo distrital.

### 3.8 ES — TJES — Espírito Santo

**Fonte:** [quadros de detalhamento de despesas — execução, empenhos, liquidações e pagamentos](https://www.tjes.jus.br/portal-transparencia/quadros-de-detalhamento-de-despesas-resolucao-cnj-no-1952014/); [portal institucional TJES](https://www.tjes.jus.br/).

- **Despesas:** execução e detalhamento de empenho/liquidação/pagamento, com potencial de separar unidade, grau de jurisdição e categoria orçamentária.
- **Pessoal:** anexos de cargos, servidores, magistrados, terceirizados e lotação — localizar as rotas específicas no portal de transparência para cada período.
- **Remuneração individual:** há publicações mensais do **Anexo VIII** para colaboradores/servidores com estrutura nominal; exemplo de [arquivo de competência 04/2025](https://www.tjes.jus.br/wp-content/uploads/ANEXO-VIII_042025_COLABORADORES.pdf). **É exemplo histórico de localização, não confirmação de completude em 2026.**
- **Fornecedores:** empenhos, liquidações, pagamentos e relação de contratados; ideal guardar CNPJ, objeto, ano, mês e estágio da despesa.
- **TI:** cruzar pagamentos com contratos de software, sistemas, datacenter, manutenção, equipamentos, links e telecom; separar investimento em hardware de serviço contínuo.
- **Cuidados:** separar TJES de eventuais fundos, e competência 2025 de execução 2026; não confundir pagamentos com precatórios e despesas administrativas.

### 3.9 GO — TJGO — Goiás

**Fontes:** [portal da transparência administrativa](https://transparencia-adm.tjgo.jus.br/); [gestão de pessoas](https://transparencia-adm.tjgo.jus.br/gestao-pessoas); [Tabela de Lotação de Pessoal](https://transparencia-adm.tjgo.jus.br/gestao-pessoas/resolucao-cnj-219-tlp); [contratos](https://transparencia-adm.tjgo.jus.br/licitacoes-contratos-e-instrumentos-de-cooperacao/contratos).

- **Despesas:** execução financeira e pagamentos disponíveis por seções; procurar favorecido, empenho e natureza.
- **Pessoal:** Anexos III–VIII, relação de servidores/magistrados, lotação nominal e TLP; arquivos indicados em PDF/planilha/CSV para algumas competências.
- **Salário:** seção de folha no eixo Gestão de Pessoas; investigar rubricas nominais por mês.
- **Fornecedores:** contratos com **empresa, CNPJ, objeto, valor, prazo, instrumento e licitação**; ligar ao pagamento e empenho, nunca somar duas vezes o valor contratado.
- **Gastos TI:** contratos fornecem uma taxonomia por objeto; cruzar com plano de contratações e valores pagos quando possível.

### 3.10 MA — TJMA — Maranhão

**Fontes:** [portal da transparência](https://www.tjma.jus.br/transparencia/portal); [quadro de cargos comissionados e funções](https://www.tjma.jus.br/transparencia/portal/pessoal/quantitativo-cargos/cargos-comissao-funcoes-confianca); [consulta mensal de folha — exemplo 01/2025](https://www.tjma.jus.br/financas/index.php?acao_portal=anexo_08&ano=2025&lista=94&mes=01&orgao=J04).

- **Despesas:** menus financeiros, Anexos I/II, gastos mensais por estrutura contábil; aprofundar consulta de empenhos/favorecidos disponível no portal.
- **Pessoal:** quadros de provimento/vacância de cargos efetivos e comissionados e funções, além de magistrados, servidores e vínculo de terceirização.
- **Salário individual — evidência forte:** folha web **pessoa por pessoa**, incluindo nome/matrícula, cargo, lotação e vários componentes de créditos, descontos e líquido da competência apresentada. A URL de 01/2025 é apenas exemplo navegável, **não dados atuais**.
- **Fornecedores/serviços:** recuperar menus de despesas e contratos, mas download relacional de empenho × fornecedor não foi validado.
- **Cuidados:** identificador `orgao=J04` pode selecionar uma unidade gestora específica; mapear todos os códigos antes de totalizar.

### 3.11 MT — TJMT — Mato Grosso

**Fontes:** [transparência e prestação de contas](https://www.tjmt.jus.br/paginas/transparencia-e-prestacao-contas); [despesas do Poder Judiciário](https://www.tjmt.jus.br/pagina/despesas-poder-judiciario); [sistema de transparência de RH](https://admrhtransparencia.tjmt.jus.br/rhsysportaltransp/).

- **Despesas:** consulta por exercício, competência, empenho, credor/favorecido, CPF/CNPJ quando divulgado, natureza e objeto; **exportações XLSX/CSV** indicadas.
- **Fornecedores:** consulta de credor e empenho; contratos e licitações em áreas próprias, incluindo projetos e planejamento de TI.
- **Pessoal:** quadro de cargos, efetivos, magistrados, terceirizados, lotações, Anexos III–VIII.
- **Folha individual:** sistema próprio de consulta, com **CAPTCHA** em algumas rotas; acesso humano e exportação permitida conforme opções do portal. **Não desenvolver bypass de CAPTCHA, nem presumir acesso irrestrito em lote.**
- **TI:** pesquisar PDTIC, planejamento de aquisições e contratos, fazendo conciliação com pagamento financeiro.
- **Cuidados:** podem coexistir caminhos distintos para folhas antigas e recentes; preservar o mês e a versão da URL.

### 3.12 MS — TJMS — Mato Grosso do Sul

**Entrada identificada:** [repositório/índice institucional de transparência](https://sti.tjms.jus.br/confluence/display/transparencia).

- **Despesas:** **a validar** página financeira atual, anexos I/II, formato de arquivo, empenhos e favorecidos.
- **Pessoal e número de pessoas:** **a validar** rotas de III–VII, TLP e quais categorias nominais estão publicadas.
- **Remuneração individual:** **a validar** Anexo VIII, competência e restrições de consulta; não afirmar disponibilidade operacional sem teste.
- **Fornecedores e TI:** **a validar** base de licitações/contratos/pagamentos e classificação por objeto.
- **Bloqueio documental:** resultados da pesquisa misturam **TJMS (Justiça estadual)** com **TRE-MS (Justiça Eleitoral)** e **TJMSP (Tribunal de Justiça Militar de SP)**. **Nunca atribuir dados desses dois órgãos ao TJMS.** Confirmar no domínio `tjms.jus.br`.

### 3.13 MG — TJMG — Minas Gerais

**Fontes:** [relatórios de execução orçamentária](https://www8.tjmg.jus.br/transparencia/relatorios/execucaoOrcamentaria.jsf); [consulta de agente público](https://www8.tjmg.jus.br/transparencia/relatorios/agentePublico.jsf); [site institucional](https://www.tjmg.jus.br/).

- **Despesas:** relatório de execução orçamentária por exercício e competência; separar dotações, empenhos, liquidação e pagamento conforme campos.
- **Pessoal:** consulta de agentes públicos/estrutura de recursos humanos, cargos, TLP, terceirizados, magistrados, efetivos e comissionados; formato **PDF/CSV** identificado em algumas consultas.
- **Salário individual:** buscar Anexo VIII específico e conferência de competência; **não considerar o relatório de agente público como evidência suficiente de salário bruto/líquido por nome**.
- **Fornecedores:** mapear o detalhe de pagamentos e contratos na seção financeira; **ainda sem confirmação de extração conjunta por empenho + CNPJ**.
- **Cuidados:** há páginas em domínio de **homologação `portal-hml.tjmg.jus.br`** indexadas; **não usá-las como fonte de produção**. Além de TJMG, podem existir fundos judiciários que exigem chave própria.

### 3.14 PA — TJPA — Pará

**Fontes:** [Portal da Transparência](https://apps.tjpa.jus.br/Transparencia/Index.aspx); [site oficial TJPA](https://www.tjpa.jus.br/).

- **Despesas:** foi localizado Anexo I oficial do TJPA com despesas de pessoal, outras despesas e agregados financeiros; [exemplo histórico de Anexo I de 01/2024](https://www.tjpa.jus.br/CMSPortal/VisualizarArquivo?idArquivo=1553622). **Não prova cobertura ou atualização de 2026**.
- **Pessoal:** localizar os anexos III–VII no portal de transparência e os quantitativos de magistrados, servidores, comissionados, terceirizados e lotações — **rota direta a validar**.
- **Quanto recebe cada pessoa:** **Anexo VIII e sistema nominal a validar**; não confundir com TRE-PA nem com folha do Poder Executivo do Pará.
- **Fornecedores/TI:** identificar consulta de despesas por credor, licitação, contrato e objeto no portal integrado; granularidade e exportação ainda **não comprovadas**.

### 3.15 PB — TJPB — Paraíba

**Fontes:** [portal da transparência](https://www.tjpb.jus.br/transparencia); [finanças](https://www.tjpb.jus.br/transparencia/financas/); [despesas](https://www.tjpb.jus.br/transparencia/financas/despesas); [gestão de pessoas](https://www.tjpb.jus.br/transparencia/gestao-de-pessoas).

- **Despesas:** anexos I/II e consultas de empenhos e pagamentos; códigos de unidades gestoras incluem **050001 (Justiça Comum)** e **530001 (Fundo)** na navegação examinada; manter separação entre gestão judicial e fundo.
- **Pessoal:** gestão de pessoas com categorias da Res. 102/2009, cargos e relações; verificar TLP, terceiros e histórico 2026.
- **Folha nominal:** localizar Anexo VIII em produção e testar exportação. **Portal de treinamento** que apareça em busca **não equivale à produção**.
- **Fornecedores/serviços:** pagamentos por empenho e credor permitem detalhar custeio e fornecedores, desde que consulta ofereça objeto/CNPJ.
- **TI:** juntar fornecedor e objeto, mais elemento de despesa; não deduzir classificação apenas pelo CNPJ.

### 3.16 PR — TJPR — Paraná

**Fontes:** [Anexo I — exemplo 06/2025](https://portal.tjpr.jus.br/transparencia/AnexoI_3404_1.html); [consulta oficial do Anexo VIII](https://portal.tjpr.jus.br/publicacao_documentos/publico/transparencia/anexoVIII.do?actionType=carregar); [portal estadual — seleção de órgão](https://www.transparencia.pr.gov.br/).

- **Despesas:** Anexo I permite decomposição de pessoal ativo, inativos/pensões, encargos e custeio/investimento. **URL indicada aponta especificamente a junho de 2025** e não representa a página da competência atual.
- **Pessoal:** quadros de agentes/cargos e TLP a localizar no portal; confirmar se o portal estadual seleciona TJPR nas consultas de interesse.
- **Folha nominal — evidência específica:** consulta de Anexo VIII com filtros **mês, ano, cargo e ativo/inativo**, porém exige **código visual/CAPTCHA**; seguir uso autorizado, não prometer raspagem em lote.
- **Fornecedores:** portal estadual lista TJPR na relação de órgãos; porém a abrangência do Judiciário nas consultas detalhadas de pagamentos, contratos e remuneração **precisa ser testada**, apesar de aparecer como órgão selecionável.
- **TI:** classificar empenhos/contratos após validar qual sistema contém efetivos pagamentos do TJPR.

### 3.17 PE — TJPE — Pernambuco

**Fontes:** [gestão financeira](https://portal.tjpe.jus.br/web/transparencia/gestao-orcamentaria-e-financeira); [Anexos I/II](https://portal.tjpe.jus.br/web/transparencia/gestao-orcamentaria-e-financeira/anexos-da-res-cnj-102-2009); [Anexos de pessoal III–VIII](https://portal.tjpe.jus.br/web/transparencia/gestao-de-pessoas/anexos-da-res-cnj-n-102-2009); [remuneração e proventos](https://portal.tjpe.jus.br/web/transparencia/gestao-de-pessoas/remuneracao-e-proventos-dos-membros-e-servidores).

- **Despesas:** execução mensal e grupos contábeis dos anexos, com necessidade de identificação da unidade e do fundo.
- **Pessoal:** cargos e remuneração de carreira, agentes públicos, terceirizados, externos, pensionistas quando disponíveis; recorte por vínculo e lotação.
- **Remuneração individual:** rota direta de Anexo VIII com planilhas mensais para magistrados e servidores, incluindo competências de 2026 localizadas na página.
- **Fornecedores:** verificar se a seção de orçamento/contratos contém pagamentos por favorecido e objetos; não confundir lista de contratados com execução financeira.
- **TI:** reconciliar contrato/serviço com pagamentos do mês para custo realizado.

### 3.18 PI — TJPI — Piauí

**Fontes:** [portal TJPI](https://transparencia.tjpi.jus.br/); [site institucional TJPI](https://www.tjpi.jus.br/); [TCE-PI — complemento externo](https://www.tcepi.tc.br/).

- **Estado de acesso:** acesso automatizado ao portal apresentou restrição HTTP em uma tentativa anterior; **isso não prova indisponibilidade pública permanente**.
- **Despesas, folha, fornecedores e quadro:** **a validar**, com visita/navegação autorizada, exportações e filtros reais.
- **Alternativa de reconciliação:** consultar prestações e peças orçamentárias do TCE-PI quando publicadas; não assumir que o TCE contenha folha nominal completa do TJPI.
- **Ação para completar o catálogo:** descobrir links institucionais de anexos I–VIII e contratos, obter uma amostra de competência e verificar se separam TJ e fundos.

### 3.19 RJ — TJRJ — Rio de Janeiro

**Fontes:** [gestão financeira](https://www.tjrj.jus.br/pagina-inicial/portal-da-transparencia/gestao-orcamentaria-e-financeira); [gestão de pessoas](https://portaltj.tjrj.jus.br/pagina-inicial/portal-da-transparencia/gestao-de-pessoas); [índice de transparência institucional](https://www.tjrj.jus.br/transpar%C3%AAncia-institucional).

- **Despesas:** execução orçamentária, anexos I/II e quadros detalhados de pagamentos, incluindo arquivos por fornecedor e fontes de recursos.
- **Pessoal:** anexos de cargos, agentes públicos, terceirizados e lotação; confirmar versões publicadas de TLP e vínculo por competência.
- **Quanto ganha cada pessoa:** buscar Anexo VIII e eventual consulta nominal em gestão de pessoas; **rota direta/exportação de 2026 não validada** nesta investigação.
- **Fornecedores:** existem relatórios detalhados de pagamentos a fornecedores em documentos anuais; consultar campos de empenho, CNPJ e descrição. Separar fornecedores pagos e fornecedores apenas contratados.
- **TI/obras:** quando houver item de despesa + fornecedor + objeto, atribuir a categoria analítica a cada linha e consolidar por mês.
- **Cuidados:** unidade TJ versus fundos; URLs de domínios `portaltj` e `www` podem coexistir.

### 3.20 RN — TJRN — Rio Grande do Norte

**Fonte:** [portal da transparência TJRN](https://transparencia.tjrn.jus.br/); [site oficial TJRN](https://www.tjrn.jus.br/).

- **Estado:** portal localizado, mas tentativa de acesso automatizado teve restrição. **Não há validação granular suficiente** para afirmar quais exports de 2026 estão operacionais.
- **Despesas:** localizar anexos I/II, execução, restos a pagar, despesas e fornecedores.
- **Pessoal:** localizar III–VII, TLP, vínculos e quantitativos por unidade.
- **Salários:** localizar Anexo VIII por competência, especialmente nome/cargo/lotação/rubricas bruto e líquido.
- **TI/fornecedores:** localizar pagamentos por CNPJ e objetos contratuais. Todos os itens **a validar**, sem supor que não existam.

### 3.21 RS — TJRS — Rio Grande do Sul

**Fontes:** [TJRS — página de API/dados abertos](https://www.tjrs.jus.br/novo/api-de-dados-abertos/); [portal estadual de transparência](https://www.transparencia.rs.gov.br/); [FAQ oficial sobre folha do Judiciário](https://www.transparencia.rs.gov.br/faq/).

- **Fato importante:** o FAQ do governo estadual explica expressamente que o painel **Pessoal do Poder Executivo** **não inclui salários do Judiciário**. O próprio portal tem referência a **“Folha TJ-RS”** ou à folha no site do TJRS.
- **Salários:** localizar a funcionalidade **Folha TJ-RS** no portal estadual ou no site do TJRS. **Não** usar base de pessoal do Executivo como proxy de magistrados/servidores judiciais.
- **Pessoal/quantitativos:** localizar Anexos IV–VII e TLP por unidade, verificando disponibilidade de dados próprios do tribunal.
- **Despesas, fornecedores, contratos e TI:** a existência de uma página de **API de dados abertos** **não comprova** que ela tenha endpoints financeiros ou de folha; catalogar cada dataset e schema antes de desenhar integração.
- **Complemento:** CNJ para valores de magistrados e painéis de despesas/pessoal; tribunal para cargos e terceirizados.

### 3.22 RO — TJRO — Rondônia

**Fontes:** [Portal eTransparente](https://etransparente.tjro.jus.br/); [exemplo de seção de contratos de 2026](https://etransparente.tjro.jus.br/categoria/item/101/ciclo-item/216/).

- **Despesas:** grande índice com orçamento, execução financeira, anexos I/II, pagamentos e diversas outras demonstrações.
- **Pessoal:** Anexos III–VIII, remuneração, lotação, terceirizados, cargos/funções e TLP.
- **Salário individual:** seção específica de remuneração e folha; validar disponibilização de colunas e arquivos mensais.
- **Fornecedores:** contratos, licitações, atas e relatórios; arquivos de contratos incluem referências recentes e opções tabulares como XLSX em páginas específicas.
- **TI:** portal separa assuntos ligados a tecnologia, obras, obras públicas e planejamento, possibilitando dimensão analítica; vincular cada obrigação a pagamento para não confundir contratação com despesa realizada.
- **Cuidados:** existem muitas categorias, cada qual com filtros e ciclos de atualização; coletar o índice e manifesto antes de baixar arquivos.

### 3.23 RR — TJRR — Roraima

**Fontes:** [gestão orçamentária/financeira](https://transparencia.tjrr.jus.br/index.php/nova-interface/eixo-vi-gestao-orcamentaria/eixo-vi-gestao-orcamentaria-2); [Anexo I e histórico](https://transparencia.tjrr.jus.br/index.php/nova-interface/eixo-vi-gestao-orcamentaria/despesas-repasses-e-receitas-resolucao-cnj-n-102-2009-anexo-i); [eixo Gestão de Pessoas](https://transparencia.tjrr.jus.br/index.php/nova-interface/eixo-viii-gestao-de-pessoas).

- **Despesas:** Anexo I mensal com arquivos PDF/ODS históricos, e execução financeira/Anexo II a partir do eixo de orçamento.
- **Pessoal:** estrutura de remuneração, cargos efetivos/providos/vagos, magistrados, servidores, quadro externo, terceirizados e TLP.
- **Folha nominal:** Anexo VIII localizado no eixo de gestão de pessoas; verificar formatos e componentes por competência 2026.
- **Fornecedores/TI:** buscar extrato de pagamento por fornecedor e contrato, ainda **sem rota de descarga relacional confirmada**; classificar pela natureza + objeto.

### 3.24 SC — TJSC — Santa Catarina

**Fontes:** [portal de transparência](https://www.tjsc.jus.br/web/transparencia); [gestão financeira](https://www.tjsc.jus.br/web/transparencia/gestao-orcamentaria-e-financeira); [gestão de pessoas](https://www.tjsc.jus.br/web/transparencia/gestao-de-pessoas); [folha de pagamento](https://www.tjsc.jus.br/web/transparencia/resolucao-cnj-n-102-e-151/folha-de-pagamento); [valores pagos a contratados](https://www.tjsc.jus.br/web/orcamento-e-financas/valores-pagos-a-contratados); [contratos e convênios](https://www.tjsc.jus.br/web/transparencia/gestao-orcamentaria/contratos-e-convenios); [relatórios CNJ](https://www.tjsc.jus.br/web/transparencia/relatorios-e-informacoes-cnj); [passivos funcionais](https://www.tjsc.jus.br/web/transparencia/passivos-funcionais).

- **Despesas:** anexos orçamentários e relatórios de despesas CNJ, inclusive agrupamentos de serviços e custeio.
- **Pessoal:** Anexos III–VII, lotação, efetivos, magistrados, terceirizados, externos, quantitativos e vínculos.
- **Salário individual:** folha nominal em página dedicada com separação magistrados/servidores e valores divulgáveis; **líquido da transparência pode não coincidir com valor depositado por omitir descontos pessoais facultativos**.
- **Fornecedores:** página de valores **efetivamente pagos a contratados**, inclusive séries recentes, e cadastros contratuais; dois lados da conciliação estão localizados.
- **Gastos setoriais:** custo administrativo, serviços gerais, infraestrutura e TI classificáveis por rubrica + objeto e fornecedores.
- **Passivos de 2026:** seção com referência a CSV e portal nacional; **não interpretar o agregado de dívida funcional como folha paga**.

### 3.25 SP — TJSP — São Paulo

**Fontes:** [Resolução 102 — pessoas e anexos](https://www.tjsp.jus.br/CanaisComunicacao/Transparencia/ResCNJ102_Default); [Resolução 215 — remuneração e lotação](https://portal.tjsp.jus.br/CanaisComunicacao/Transparencia/ResCNJ215_Default); [contas públicas e execução financeira](https://www.tjsp.jus.br/CanaisComunicacao/Transparencia/ContasPublicas_ExecucaoOrcamentariaFinanceira_Default); [execução estadual SIAFEM — órgão 03000](https://www.fazenda.sp.gov.br/SigeoLei131/Paginas/ConsultaDespesaAno.aspx?orgao=03000).

- **Despesas:** SIAFEM/SP e páginas de contas públicas permitem consultar despesas por estágio (empenho, liquidação, pagamento), exercício, rubrica e favorecido conforme campos da tela; atualizações mais frequentes do que arquivos anuais.
- **Pessoal:** Anexos III–VII, quadro de cargos, lotações TLP, efetivos/comissionados e magistrados.
- **Folha nominal:** Res. 102/215, páginas de remuneração e detalhamentos; validar formato e competência por categoria de pessoal.
- **Fornecedores:** SIAFEM + licitações/contratos e pagamentos; usar órgão/UG corretos para excluir outros poderes.
- **TI:** elemento/subelemento/contrato e objeto oferecem decomposição de infraestrutura, softwares, licenciamento, terceirização e equipamentos.
- **Cuidados:** painéis estaduais de pessoal do **Poder Executivo não substituem os do TJSP**; usar fontes judiciais para remuneração. A consulta SIAFEM por órgão deve ser validada quanto às UGs e fundos abrangidos.

### 3.26 SE — TJSE — Sergipe

**Fontes:** [transparência no portal](https://www.tjse.jus.br/portal/centro-de-inteligencia-da-justica-estadual-de-sergipe-cijese/itemlist/category/50-transparencia); [folha — relatório CNJ](https://www.tjse.jus.br/portal/transparencia/relatorio-cnj-folha-de-pagamento); [mapa oficial do portal](https://www.gtic.tjse.jus.br/portal/poder-judiciario/mapa-do-site).

- **Despesas:** navegação inclui despesas por fornecedor, empenhos e grupos de despesa, além de Anexos I/II.
- **Pessoal:** Anexos III–VII, servidores, magistrados, terceiros, vínculos e quadro/cargos.
- **Salário individual:** seção de folha CNJ com planilhas publicadas em exercícios anteriores; **confirmar competências 2026**.
- **Fornecedores:** mapa do site referencia fornecedores e empenho; validar colunas exportáveis por credor e contrato.
- **TI:** classificar com grupos contábeis e objetos; solicitar detalhamento de licitação e empenho quando rótulo for genérico.

### 3.27 TO — TJTO — Tocantins

**Fontes:** [Portal da Transparência](https://transparencia.tjto.jus.br/); [índice de serviços de transparência](https://tjto.jus.br/servicos/33); [site oficial](https://www.tjto.jus.br/).

- **Despesas:** portal com navegação financeira, despesas, orçamento, diárias e contratos; parte do acervo passa por integração/migração entre portais.
- **Pessoal:** localizar quadro, funções, TLP, lotações, terceiros e anexos III–VII; **rotas diretas a validar**.
- **Salário individual:** localizar Anexo VIII na área de recursos humanos, confirmar se publica nomes, rubricas e competência com exportação.
- **Fornecedores:** licitações, contratos e despesas por credor identificados como assuntos da transparência; vinculação por CNPJ/empenho **a validar**.
- **TI:** após obter contrato/elemento/objeto, categorizar tecnologia, obras, energia, serviços, segurança, limpeza e manutenção, distinguindo aquisição e pagamento.

---

## 4. Catálogo de campos que o Cívica deve preservar (mínimo para granularidade real)

### 4.1 Unidade e período — `jud_tribunal`, `jud_unidade`, `jud_periodo`

| Campo canônico | Significado |
|---|---|
| `tribunal_sigla` / `uf` | `TJAC`...`TJTO` / `AC`...`TO`, TJDFT/DF |
| `unidade_gestora_codigo` | código da unidade gestora financeira, **sem mesclar fundos** |
| `esfera_orcamentaria` | estadual / federal (TJDFT) |
| `grau_jurisdicao` | 1º, 2º, administrativo, não disponível |
| `unidade_lotacao`, `comarca`, `municipio_ibge` | estrutura administrativa e territorial, com proveniência |
| `ano_exercicio`, `mes_competencia`, `data_pagamento`, `data_publicacao` | datas **distintas**; não presumir mês da folha igual ao mês do depósito |
| `fonte_url`, `arquivo_sha256`, `capturado_em`, `ultima_atualizacao_fonte` | trilha de auditoria e idempotência |

### 4.2 Pessoal — quadro, vínculo e salário

**Tabela `jud_pessoa_vinculo` (base de composição de pessoal):**

`tribunal`, `competencia`, `pessoa_id_interno`, `nome_publico`, `matricula_publica_se_necessaria`, `categoria` (magistrado/servidor/terceirizado/estagiario/cedido/requisitado/aposentado/pensionista), `tipo_vinculo` (efetivo/sem_vinculo/comissionado/cedido/etc.), `cargo`, `carreira`, `funcao`, `lotacao`, `grau`, `comarca`, `data_inicio`/`data_fim` quando públicas, `origem_anexo`, `fonte_url`.

**Tabela `jud_folha_individual`:**

`tribunal`, `competencia`, `pessoa_id_interno`, `categoria`, `remuneracao_base`, `subsidio`, `vantagens_pessoais`, `funcao_comissionada`, `gratificacoes`, `vantagens_eventuais`, `adicionais`, `indenizacoes`, `beneficios`, `retroativos_pagos`, `total_creditos_divulgados`, `previdencia`, `imposto_renda`, `retencao_teto`, `total_descontos_divulgados`, `liquido_divulgado`, `rubrica_original`, `fonte_url`.

**Tabela `jud_quadro_pessoal`:**

`tribunal`, `competencia`, `categoria`, `cargo`, `carreira`, `grau`, `lotacao`, `cargos_criados`, `cargos_providos`, `cargos_vagos`, `pessoas_ativas_distintas`, `postos_terceirizados`, `fonte`.

Regras fundamentais:

1. **Nome não é chave estável.** Preferir código funcional público e chave composta dentro do órgão, respeitando proteção de dados; manter `pessoa_id_interno` como surrogate. Não coletar CPF integral, banco, endereço ou descontos íntimos.
2. **Tabelas III não informam salário efetivamente pago.** Podem informar só piso/teto/posição na carreira.
3. **Folha do mês** pode conter férias, 13º, passivos retroativos, indenizações, plantões e ajustes. Mostrar valor base e total bruto separadamente; nunca rotular todo bruto como “salário fixo”.
4. **Benefícios/indenizações** podem ou não integrar a métrica orçamentária de pessoal; distinguir total de recursos humanos do conceito de despesa de pessoal da LRF e das rubricas do Anexo I.
5. **Aposentados/pensionistas** não compõem a força de trabalho ativa; separar custos de quem está em atividade de desembolsos previdenciários.
6. **Uma pessoa pode ser efetiva e exercer função comissionada.** É **uma pessoa**, com cargos/vínculos acumulados; não contar duas vezes.
7. **Terceirizado** é geralmente empregado de empresa; custo da contratação pertence à despesa com serviços e **não é sua remuneração individual**, salvo dados específicos regularmente publicados.
8. **`líquido_divulgado` ≠ necessariamente depósito bancário:** consignações ou descontos facultativos podem não aparecer por proteção da esfera privada.
9. **Passivos funcionais a pagar** são obrigações pendentes, não despesas pagas no mês; em 2026, a divulgação nacional de passivos segue regime **agregado e não nominal** (Res. CNJ 677/2026).

### 4.3 Despesas e pagamentos — `jud_empenho`, `jud_liquidacao`, `jud_pagamento`

Para cada registro: `tribunal`, `unidade_gestora`, `exercicio`, `id_empenho`, `id_liquidacao`, `id_ordem_pagamento`, `data_empenho`, `data_liquidacao`, `data_pagamento`, `fonte_recurso`, `programa`, `acao`, `natureza_despesa`, `elemento`, `subelemento`, `descricao_objeto`, `credor_nome`, `credor_cnpj_publico`, `valor_empenhado`, `valor_liquidado`, `valor_pago`, `anulado`, `restos_a_pagar`, `id_contrato`, `modalidade_licitacao`, `fonte_url`.

Conceitos que **não** podem ser trocados:

- **Dotação:** autorização para gastar.
- **Empenho:** compromisso orçamentário; não comprova entrega nem transferência ao fornecedor.
- **Liquidação:** reconhecimento da entrega/obrigação, ainda não comprova pagamento.
- **Pagamento:** desembolso efetivo no âmbito do registro. Para “quem recebeu quanto”, usar **pagamentos**, descontando estornos e restituições pertinentes.
- **Valor global do contrato:** montante contratado, muitas vezes plurianual, **não é gasto do exercício**.
- **Restos a pagar:** pagamento em exercício posterior de despesa empenhada anteriormente; separar exercício do empenho e data do pagamento.

### 4.4 Fornecedores e contratos — `jud_fornecedor`, `jud_contrato`

`cnpj`, `razao_social`, `tipo_pessoa`, `objeto_contrato`, `data_inicio`, `data_fim`, `modalidade`, `numero_processo_administrativo`, `numero_licitacao`, `numero_contrato`, `valor_global_original`, `valor_atualizado`, `valor_aditivos`, `valor_pago_no_ano`, `fonte_pncp`, `fonte_tj`, `situacao`.

**Fonte complementar:** [Portal Nacional de Contratações Públicas — PNCP](https://www.gov.br/pncp/pt-br). **Nunca** considerar ausência no PNCP prova de inexistência de contrato ou pagamento. Priorizar a contratação oficial do tribunal, reconciliar pelo CNPJ + número/ano + unidade, e usar o PNCP como reforço.

---

## 5. Taxonomia de gastos — a resposta “quanto foi para TI?”

A classificação analítica do Cívica deve acrescentar uma camada interpretável à classificação contábil **sem substituí-la**.

| `categoria_analitica` | Subcategorias desejadas | Sinais para classificar | Atenção |
|---|---|---|---|
| **Pessoal ativo** | magistrados, efetivos, comissionados; vencimentos, subsídios, gratificações | Anexo I + natureza de pessoal + folha nominal | não somar a folha individual ao Anexo I como se fossem despesas extras |
| **Inativos e pensões** | aposentados, pensionistas, encargos respectivos | folha previdenciária, rubrica e natureza | separar de força de trabalho ativa |
| **Benefícios e indenizações** | saúde, alimentação, transporte, moradia, férias indenizadas, auxílio pré-escolar, retroativos | folha, auxílios, rubricas, Anexo I | conferir se estão classificados como pessoal ou custeio na origem |
| **Terceirização de pessoas** | limpeza, vigilância, recepção, apoio administrativo, serviços contínuos | contrato, postos, medição e pagamento | empregado terceirizado não integra o quadro efetivo |
| **TI — software** | licenças, SaaS, sistemas processuais, manutenção, desenvolvimento e sustentação | objeto, contrato, empenho e subelemento | não tratar todo “serviços de terceiros” como TI |
| **TI — infraestrutura** | datacenter, cloud, servidores, armazenamento, redes, segurança cibernética, backup | objeto, número do contrato, fornecedor, termo de referência | equipamentos de informática podem estar em grupo amplo de bens permanentes |
| **Telecom** | links, telefonia, internet, dados | contratos, objeto, natureza | pode ser separado de TI para comparação setorial |
| **Obras e engenharia** | construção de fóruns, reforma, acessibilidade, projetos, manutenção predial | contrato de obra, medição, investimento, processo | obra empenhada não significa obra paga ou concluída |
| **Imóveis e instalações** | aluguel, condomínio, energia, água, manutenção, limpeza | pagamentos recorrentes, contrato, objeto | definir se aluguel é custeio imobiliário ou infraestrutura |
| **Segurança patrimonial** | vigilância, monitoramento, controle de acesso | contrato, fornecedor e descrição | diferenciar de segurança da informação (TI) |
| **Material e patrimônio** | escritório, mobiliário, equipamentos, veículos, consumo | compra, patrimônio, contrato, natureza | separar materiais permanentes de consumo |
| **Transporte e deslocamento** | viagens, diárias, passagens, veículos, combustíveis | diárias e contratos | diárias pagas a servidores não são salários regulares |
| **Serviços jurídicos e apoio judicial** | perícia, tradução, correios, digitalização, publicação, serviços cartorários | objeto, processo, empenho | despesas processuais e administrativas têm naturezas distintas |
| **Treinamento e capacitação** | cursos, eventos, pós-graduação, escolas judiciais | objeto do pagamento | pode haver unidade orçamentária separada |
| **Outros/indeterminados** | categoria não resolvida | registrar código de origem e motivo | **não forçar** classificação com baixa confiança |

### Regras específicas de classificação contábil

- `3.3.90.40` costuma identificar **serviços de tecnologia da informação e comunicação — pessoa jurídica** em classificações aplicáveis, mas a forma exata depende do plano contábil e do exercício: verificar definição usada pelo órgão.
- `4.4.90.52` é **equipamentos e material permanente**, não significa automaticamente TI.
- `3.3.90.39` é **outros serviços de terceiros — PJ**: pode conter TI, limpeza, consultoria etc.; precisa de objeto/subelemento/contrato.
- `3.3.90.37` é **locação de mão de obra**: não significa automaticamente que todo o valor é “salário de terceirizados”; pertence ao custo do contrato.
- Um **mesmo fornecedor** pode executar objetos de categorias distintas. Classificar **linha de empenho/pagamento ou item contratual**, não empresa inteira.

**Auditoria de classificação:** guardar `categoria`, `subcategoria`, `regra`, `evidencia_textual`, `confianca`, `revisado_por`, `fonte_url`; não publicar categoria inferida como se fosse classificação oficial do tribunal.

---

## 6. Indicadores prontos para a interface do Cívica

**Por TJ, ano, mês e unidade (somente quando cobertura suficiente):**

1. `despesa_paga_total` e `despesa_empenhada_total` — lado a lado, nunca intercambiáveis.
2. `despesa_pessoal_ativo`, `inativos_pensoes`, `encargos`, `beneficios`, `terceirizacao` — exibir o conceito e a origem, inclusive sobreposições.
3. `participacao_pessoal_no_total` — numerador e denominador **da mesma base e intervalo**.
4. `qtd_magistrados_ativos`, `qtd_servidores_efetivos`, `qtd_comissionados_sem_vinculo`, `qtd_terceirizados`, `qtd_estagiarios`, `qtd_requisitados` — com data de referência.
5. `qtd_cargos_providos` e `qtd_cargos_vagos` — sem confundir com número de pessoas.
6. `gasto_folha_bruta_divulgada` e mediana por categoria — explicar se inclui 13º, férias, retroativos e indenizações; **não comparar médias mensais de competências distintas**.
7. `total_pago_a_fornecedores`, `quantidade_fornecedores_cnpj_unico`, `quantidade_contratos`, `pagamentos_por_fornecedor` — base pagamento, com data.
8. `gasto_ti_pago`, `gasto_obras_pago`, `gasto_limpeza_pago`, `gasto_vigilancia_pago`, `gasto_energia_pago` etc., com **proporção classificada**.
9. `cobertura_fontes` — meses publicados / meses esperados, linhas com CNPJ/objeto, percentagem da despesa paga classificada.
10. `custo_por_processo_baixado` / `servidores_por_magistrado` — apenas quando período, universo de despesa e estatística processual estão compatíveis; não implica julgamento de qualidade.

**Telas sugeridas:**

- **Visão geral do TJ:** orçamento executado, gasto pago, composição, série histórica e cobertura.
- **Para onde vai o dinheiro?** mapa de categorias (pessoal, TI, obras, contratos, manutenção, terceiros), drill-down para rubricas e pagamentos.
- **Quem trabalha?** quantitativos de cargos e pessoas, magistratura, servidores, comissionados, requisitados, terceirizados, lotação e estrutura por grau/comarca.
- **Remuneração:** busca nominal de cargos/agentes cuja informação seja publicável, com tabela de rubricas mensais e indicador explícito de competência e de remuneração extraordinária; evitar visões que induzam à conclusão de que verba eventual é salário fixo.
- **Fornecedores e contratos:** pesquisar CNPJ, fornecedor, contrato e gasto por objeto; abrir empenhos e pagamentos, documentos e fonte oficial.
- **Metodologia:** cada gráfico deve expor `fonte`, `competência`, `estágio da despesa`, `dados ausentes`, `situação da reconciliação` e link para evidência.

---

## 7. Estratégia de extração, em ordem operacional

**Etapa A — Reconhecimento por TJ:** registrar URL de entrada, rota de Anexos I–VIII, TLP, fornecedores, contratos, empenhos, pagamentos; competência mais recente, formatos HTML/CSV/ODS/XLSX/PDF/API; CAPTCHA/403, paginação, volume e licença/termos. **Sem inferir volume de dados baixáveis a partir da mera presença do menu.**

**Etapa B — Amostra segura:** uma competência de 2026 de cada família de dados (financeiro, RH, remuneração, fornecedores). Salvar RAW fora do banco oficial com checksum e cabeçalhos; validar unidades gestoras e quantidades antes de escalar.

**Etapa C — Contrato de dados:** schema canônico acima + teste de idempotência + reconciliação mensal + trilha dos valores originais. Campos não publicados ficam `NULL` e `availability_reason`, **não zero**.

**Etapa D — Folha:** guardar rubricas do Anexo VIII preservadas; relacionar com quadro de pessoal via IDs permitidos, **sem publicar identificadores sensíveis**; separar servidores e magistrados; evitar duplicar verbas transitadas por mais de uma fonte.

**Etapa E — Fornecedores:** extrair empenhos, liquidações, pagamentos e contratos, depois classificar por objeto e elemento; conferência de total por estágio. Validar que um pagamento não seja duplicado por empenho/contabilidade/fonte de divulgação.

**Etapa F — Expansão histórica:** só depois de cada conector passar nos testes de uma competência. Fazer backfill em lotes com documentação de histórico disponível e atualização retroativa (last-known-good).

### Gates mínimos de aceitação por TJ

- `PORTAL_VALIDADO=YES`: URL abre e conteúdo pertence ao **TJ correto**.
- `FINANCEIRO_ANEXO_I=YES`: pelo menos uma competência de 2026 recuperada com totais reconciliáveis.
- `PESSOAL_VINCULOS=YES`: quadro detalhado sem confundir cargos e pessoas.
- `FOLHA_NOMINAL=YES|PARTIAL|BLOCKED`: ao menos uma folha nominal ou bloqueio documentado; acesso conforme restrições normais.
- `FORNECEDOR_PAGAMENTO=YES|PARTIAL|BLOCKED`: **pagamentos**, não só contratos.
- `TI_CLASSIFICACAO=YES|PARTIAL|BLOCKED`: cobertura de linha por objeto e natureza, com exemplo auditável.
- `EXPORT_MAQUINA=YES|NO`: API, CSV, ODS, XLSX; PDF apenas quando legal e tecnicamente necessário, mantendo fonte.
- `VALORES_RECONCILIADOS=YES|NO`: resultado agregado do detalhe versus total oficial, documentando diferenças de regime, estágio e período.
- `REPLAY_NO_CHANGE=YES|NO`: rodar mesmo lote novamente sem duplicar linhas.
- `PRODUCAO_ALTERADA=NO` durante fase exploratória.

**Atenção à infraestrutura do Cívica:** não presumir que existe orçamento ilimitado de armazenamento no PostgreSQL. Os PDFs e XLSX brutos devem ir para staging/armazenamento apropriado, e o banco principal deve conter fatos normalizados, índices e metadados de origem com orçamento medido. Definir baseline e limite **antes** da primeira carga.

---

## 8. Pendências explícitas — para não confundir o mapa com uma integração concluída

| Tribunal | Lacuna prioritária |
|---|---|
| TJMS | confirmar rotas oficiais atuais de orçamento, Anexos III–VIII, fornecedores, exportação; prevenir confusão com TRE-MS e TJMSP |
| TJPI | acesso autorizado ao portal, descobrir anexos, verificar restrição HTTP e formatos |
| TJRN | acesso autorizado, descobrir anexos, contratos e remuneração nominal |
| TJPA | localizar Anexo VIII atual, contratos, pagamentos e quadro de pessoal, além do Anexo I localizado |
| TJRS | obter rotas TJRS/“Folha TJ-RS” e confirmar se há API financeira e/ou folha — não usar painel do Executivo |
| TJMG | confirmar Anexo VIII nominal em produção e pagamentos detalhados por favorecido |
| TJRJ | localizar folha nominal de 2026 e modelo estável de pagamentos a fornecedor |
| TJPB | confirmar folha nominal de 2026, schema de exportação e unidades gestoras |
| TJPR | fluxo permitido para Anexo VIII com CAPTCHA, histórico e pagamentos no portal estadual |
| TJAP | conferir cobertura temporal da folha nominal e resultado das consultas SIG |
| TJTO | navegar portais antigo/novo e validar folha, fornecedores, separação financeira |
| Demais | validar competência mais recente, formato, schema, paginação, idempotência, licenciamento e reconciliação |

---

## 9. Fontes metodológicas e links de conferência nacionais

- [CNJ — Resolução 102/2009](https://atos.cnj.jus.br/atos/detalhar/69)
- [CNJ — índice dos Anexos I a VIII](https://www.cnj.jus.br/apresentacao-5/)
- [CNJ — Resolução 215/2015](https://atos.cnj.jus.br/atos/detalhar/2236)
- [CNJ — índice de remuneração por tribunal](https://www.cnj.jus.br/pagina-de-remuneracao-nos-sites-dos-tribunais/)
- [CNJ — painel nacional de remuneração de magistrados](https://www.cnj.jus.br/transparencia-cnj/remuneracao-dos-magistrados/)
- [CNJ — painéis estatísticos, orçamento e pessoal/MPM](https://www.cnj.jus.br/paineis-cnj/)
- [CNJ — Resolução 677/2026, Portal Nacional de Passivos Funcionais](https://atos.cnj.jus.br/atos/detalhar/6883)
- [CNJ — explicação sobre caráter agregado dos passivos funcionais](https://www.cnj.jus.br/judiciario-tera-portal-unificado-para-consulta-de-despesas-de-pessoal-pendentes-de-quitacao/)
- [DadosJusBr — dados consolidados de remuneração (com escopo limitado, não substitui folha integral de servidores)](https://dadosjusbr.org/)
- [PNCP — contratações públicas](https://www.gov.br/pncp/pt-br)
- [TJCE — contrato público de API e IDs dos anexos](https://www.tjce.jus.br/transparencia/dados-abertos/)
- [TJDFT — empenhos, pagamentos e pessoal](https://www.tjdft.jus.br/transparencia/gestao-orcamentaria)
- [TJSC — informações de pagamento a contratados e folha](https://www.tjsc.jus.br/web/transparencia)
- [Governo RS — esclarecimento de que a folha do Executivo não contém o TJRS](https://www.transparencia.rs.gov.br/faq/)

**Última revisão documental:** 08/11/2026. As páginas são dinâmicas: validar link, disponibilidade, data de referência, completude e regras de acesso antes de construir um collector de produção. Este catálogo **não** afirma ter apurado remuneração de todos os funcionários nem todas as despesas dos 27 tribunais; entrega os **caminhos, campos-alvo, evidências e lacunas** para chegar a essa granularidade com rastreabilidade.
