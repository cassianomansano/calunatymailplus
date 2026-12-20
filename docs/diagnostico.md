# Diagnóstico da migração de e-mail Calunaty

**19/12/2026 · Etapa 0 (M0) · Aguardando revisão.**

Consultas de leitura a Proxmox, Stalwart, Cloudflare, Roundcube, IMAP da KingHost e Central de IA. O diagnóstico contém informações operacionais. O commit fica local porque o repositório de origem é público.

## 1. Stalwart e fluxo de provisionamento

A CT 104 [mail-core - pve02], em `172.31.37.125`, executa **Stalwart 0.16.20**, com `stalwart-cli 1.0.12`. O serviço `stalwart.service` inicia o executável com `/opt/stalwart-mail/etc/config.json`. Esse arquivo inicializa o armazenamento. A configuração efetiva fica no registro do servidor, administrado pela WebUI ou pela API JMAP, com a CLI apontando para `http://127.0.0.1:8080` dentro da CT. [Configuração a partir da versão 0.16](https://stalw.art/blog/stalwart-0-16/).

| Consulta efetiva | Resultado |
| --- | --- |
| `stalwart --version` | `0.16.20` |
| `stalwart-cli query Domain --json --no-color` | `superformseps.com.br`, `mailtest.wxdev.com.br` e `wxdev.com.br`, todos habilitados. `superformseps.com.br` está documentado como domínio de produção no runbook local. |
| `stalwart-cli query Tenant --json --no-color` | Zero objetos `Tenant`. A separação que o fluxo atual implementa usa objetos `Domain`, contas por domínio e rotas SMTP. |
| `./bin/mail-company-onboard --plan --domain calunaty.com.br` | Domínio, caixa principal de exemplo e rota Calunaty ausentes. O plano mostra aliases de exemplo, sem relação confirmada com o inventário KingHost. |
| TLS por `openssl s_client` | Certificado de `mail.wxdev.com.br` validado nas portas 465 e 993, conectando ao IP interno. |

O projeto em `/home/cassiano/mail-platform` no pve02 oferece:

- `bin/mail-company-onboard` para verificar ou planejar e, no modo de aplicação, criar o domínio e a caixa principal, definir aliases, instalar o relay SMTP2GO exclusivo e reconstruir a expressão **global** de rotas a partir do registro de domínios. O modo de aplicação exige a credencial de relay. O piloto no servidor compartilhado precisa de aprovação explícita se usar esse modo, pois ele altera um objeto global. A rota atual de relatórios `platform-reports` precisa ser preservada junto com a da SuperForms.
- `bin/mail-user-create` para caixas adicionais, com quota inicial de 5 GiB. A quota de origem é maior em pelo menos uma caixa. O tamanho efetivamente usado é tratado separadamente abaixo.
- O plano imprime orientações de DNS. O provisionamento cria o domínio com DNS e certificados em modo manual. A publicação de MX, SPF, DKIM e demais registros é uma operação separada. A consulta `DkimSignature` retornou seis objetos no servidor. A criação e o alinhamento do DKIM de `calunaty.com.br` ainda precisam ser verificados para o domínio novo.
- `bin/mail-imap-migrate` usa `imapsync` e está parametrizado para origem Hostinger e destino IMAP local. A execução de M1 exige adaptar a origem para a KingHost e ensaiar mapeamento de pastas, metadados e repetição incremental.
- O volume de dados é `nvme-data`, com backup habilitado no mount da CT. `df -h /opt/stalwart-mail` mostrou 150 GiB disponíveis em números arredondados. O timer de backup lógico e os healthchecks da CT e do host estão ativos. O backup lógico e o healthcheck locais tiveram execução bem-sucedida no dia. `pvesm list pbs_truenas --vmid 104` mostrou backup de 19/12 às 08:50:05 UTC. O runbook registra restauração anterior em clone. Este diagnóstico confirma existência dos backups. A restauração atual de mensagens e a cópia independente fora do parque continuam pendentes.

## 2. Antispam, treino e acesso administrativo

| Evidência por CLI no servidor | Resultado observado |
| --- | --- |
| `get SpamSettings` | `enable=true`, `scoreSpam=5`, `scoreReject=0`, `scoreDiscard=0`, `greylistFor=null`, `trustContacts=true`, `trustReplies=true`. Escore 5 encaminha para Junk. Zero desabilita rejeição e descarte por escore. |
| `get MtaStageData` | `enableSpamFilter` avalia `is_empty(authenticated_as)`. O teste de recebimento precisa passar pelo SMTP de entrada sem autenticação. |
| `get SpamClassifier` | Modelo configurado `FtrlFh`, mínimo de 100 amostras spam e 100 legítimas, treino a cada 12 horas. Aprendizado por contato e resposta habilitado. |
| `query SpamTrainingSample` | Zero amostras listadas. A consulta, sozinha, não comprova o estado de modelos treinados anteriormente. |
| `get SpamLlm` e `query AiModel` | `SpamLlm` desativado e zero modelos configurados. |
| `get Enterprise` | Campo de licença sem valor ou referência preenchida. A consulta imprimiu somente o estado do campo. Não há licença ativa comprovada para usar o LLM nativo. |

A versão instalada usa um classificador estatístico configurado como `FtrlFh`. O comportamento documentado é registrar amostra de spam ao mover para Junk e de mensagem legítima ao tirar de Junk, salvo ao mover para Lixeira. O modelo tem componente compartilhado entre contas. Antes de importar amostras em volume no servidor compartilhado, é preciso aprovar esse impacto e verificar no piloto os eventos de treino e a entrega em Junk. Para o domínio bloqueado, testar uma regra por destinatário/conta que encaminhe para Junk, incluindo subdomínios e excluindo coincidências como `naoredecomercial.de`. Nenhuma amostra foi adicionada nem houve teste de entrega nesta etapa. [Configuração do antispam](https://stalw.art/docs/spamfilter/settings/general/), [treino por pasta](https://www.stalwart.email/docs/spamfilter/classifier/training/) e [licença do SpamLlm](https://stalw.art/docs/ref/object/spam-llm/).

Para P2, a documentação do Stalwart descreve autenticação IMAP como `<alvo>%<administrador>` com a senha do administrador e permissões `impersonate` e `authenticate`. A permissão é ampla no servidor compartilhado. O mecanismo precisa passar por teste na versão instalada em caixa dedicada. A escolha da credencial, do escopo e de como limitar a execução às caixas Calunaty fica para antes de P2. [Acesso administrativo IMAP](https://www.stalwart.email/docs/auth/authorization/administrator/).

## 3. KingHost e DNS

### Caixas e regras do painel KingHost

Fonte principal: levantamento no painel administrativo, compartilhado por Cassiano. Foram conferidos o gerenciamento do domínio, a lista completa de contas (sem paginação), a busca por `custos`, os detalhes do Pega-Tudo e do alias `rh@`, os múltiplos recebimentos das 18 caixas e do alias, e os múltiplos envios das 18 caixas. O levantamento foi apenas de leitura.

| Caixa | Status | Espaço usado | Quota |
| --- | --- | ---: | ---: |
| `atendimento@calunaty.com.br` | Ativado | 298,249 Mb | 5000.00 Mb |
| `automacao@calunaty.com.br` | Ativado | 5,468 Mb | 1000.00 Mb |
| `calunaty@calunaty.com.br` | Ativado | 538,749 Mb | 10000.00 Mb |
| `danillomochi@calunaty.com.br` | Ativado | 3,894 Mb | 5000.00 Mb |
| `danilo@calunaty.com.br` | Ativado | 23,880 Mb | 5000.00 Mb |
| `davi@calunaty.com.br` | Ativado | 62,945 Mb | 5000.00 Mb |
| `eliabe@calunaty.com.br` | Ativado | 7,323 Mb | 5000.00 Mb |
| `francisco@calunaty.com.br` | Ativado | 2,996 Mb | 5000.00 Mb |
| `guilherme@calunaty.com.br` | Ativado | 47,275 Mb | 5000.00 Mb |
| `gustavo@calunaty.com.br` | Desativado | 0,017 Mb | 5000.00 Mb |
| `ismael@calunaty.com.br` | Desativado | 472,180 Mb | 5000.00 Mb |
| `lael@calunaty.com.br` | Ativado | 2,240 Mb | 5000.00 Mb |
| `marcos@calunaty.com.br` | Ativado | 600,950 Mb | 5000.00 Mb |
| `marcosvinicius@calunaty.com.br` | Ativado | 58,739 Mb | 5000.00 Mb |
| `maykon@calunaty.com.br` | Ativado | 20,441 Mb | 5000.00 Mb |
| `naoresponda@calunaty.com.br` | Ativado | 683,841 Mb | 1000.00 Mb |
| `nicolas@calunaty.com.br` | Ativado | 1.033,364 Mb | 5000.00 Mb |
| `renato@calunaty.com.br` | Desativado | 72,993 Mb | 5000.00 Mb |

São **18 caixas**, 15 ativas e 3 desativadas, com **3.935,544 Mb** em uso e **87.000 Mb** de quota nominal somada, preservando a unidade apresentada pelo painel. O cabeçalho do plano mostra **84,96 GB usados e 20 contas**. Seu total não foi reconciliado com a listagem do domínio. A listagem é a base para dimensionar o domínio. Confirmar o volume por pasta no pré-sync antes de reservar capacidade ou estimar duração.

| Origem | Regra | Destino | Mantém cópia? |
| --- | --- | --- | --- |
| `rh@calunaty.com.br` | Alias | `nicolas@calunaty.com.br` | Não exibido. Alias sem caixa própria. |
| Pega-Tudo | Catch-all ativo | `calunaty@calunaty.com.br` | Não exibido. |
| `marcos@calunaty.com.br` | Múltiplos recebimentos | `automacao@calunaty.com.br` | Sim, conforme descrição no painel. |
| `nicolas@calunaty.com.br` | Múltiplos recebimentos | `automacao@calunaty.com.br` | Sim, conforme descrição no painel. |

O painel mostrou **quatro regras**. Não foram encontrados múltiplos recebimentos nas demais caixas nem múltiplos envios. A categoria listas de distribuição não foi exibida nas telas e tipos disponíveis.

**Divergência com o PRD:** `custos@` não aparece como caixa, alias ou regra. O Pega-Tudo direciona endereços inexistentes para `calunaty@`, portanto é o caminho provável para `custos@`. Falta um teste de entrega autorizado para confirmar. Antes de M1, decidir se o destino deve preservar o Pega-Tudo, usar um alias explícito para `custos@`, ou preservar ambos.

### Conferência por IMAP e Roundcube

Consulta no próprio servidor da automação por IMAP TLS, com as credenciais já configuradas. Foram realizadas consultas `LIST`, `STATUS`, `GETQUOTAROOT` e `SEARCH` após `EXAMINE`. Somente metadados foram coletados. Os valores IMAP são uma medição distinta do painel.

| Caixa | Uso / quota por IMAP | Pastas | Mensagens na Entrada |
| --- | ---: | ---: | ---: |
| `calunaty@calunaty.com.br` | 551.773 / 10.240.000 KiB | 24 | 84 |
| `automacao@calunaty.com.br` | 5.845 / 1.024.000 KiB | 2 | 130 |

A consulta `SELECT username ... FROM users` no MariaDB interno encontrou nove endereços locais. O painel confirma que alguns desses cadastros correspondem a caixas desativadas e lista caixas que nunca apareceram no Roundcube consultado.

A busca pelo remetente exato do PRD retornou **uma mensagem** na Entrada de `calunaty@`. A mensagem não foi aberta, exportada ou executada. A fixture original poderá ser capturada separadamente para os testes das etapas seguintes.

### DNS atual

Zona `calunaty.com.br` ativa na **Cloudflare**, com NS `george.ns.cloudflare.com` e `daphne.ns.cloudflare.com`. Evidências de `GET /zones/…/dns_records` e `dig @george.ns.cloudflare.com`.

| Registro | Valor |
| --- | --- |
| MX do domínio | Prioridade 5 para `mx-vip-01.kinghost.net` e `mx-vip-02.kinghost.net`. Cloudflare em Auto e resposta autoritativa com TTL 300 s. |
| SPF do domínio | `v=spf1 include:_spf.kinghost.net include:mxsmtp.sendpulse.com -all` |
| DKIM | TXT `sign._domainkey.calunaty.com.br` com chave pública. Confirmar os seletores usados por cada emissor antes de alterar o DNS. |
| DMARC | `v=DMARC1; p=none;` |
| `imap`, `smtp`, `mail`, `pop` | CNAME para `emailssl-vip.kinghost.net`, DNS-only. |
| `autoconfig` e `autodiscover` | CNAME para `autoconfig.kinghost.net`, DNS-only. |
| `webmail` | CNAME com proxy Cloudflare para `emailssl-vip.kinghost.net`. O HTML público contém a marca KingHost. |

A virada precisa preservar os emissores legítimos existentes, incluindo SendPulse. Também precisa decidir a publicação do Roundcube personalizado e o hostname TLS dos clientes, porque o MX, o webmail e a descoberta automática são registros distintos.

## 4. Saída SMTP e reputação

- `nft list ruleset` no servidor mostrou `tcp dport 25 ct state new reject with tcp reset` na cadeia de saída. O envio direto está indisponível pelas regras atuais.
- O IP de saída observado por consulta HTTPS foi `201.46.121.235`, o mesmo publicado em `mail.wxdev.com.br`. A observação histórica do mesmo IP reforça a estabilidade. O vínculo contratual de IP fixo não foi comprovado.
- A consulta PTR de `201.46.121.235` retornou `NXDOMAIN`. Consultas pelo resolvedor da Oficina a Spamhaus ZEN, SpamCop e Barracuda retornaram `NXDOMAIN` para o IP e responderam positivamente aos respectivos controles em `127.0.0.2`. Resultado pontual, sem garantia de reputação no Gmail ou Outlook.
- `get MtaOutboundStrategy` mostrou rotas local, `platform-reports`, `smtp2go` para SuperForms e MX direto como padrão. O relay Calunaty está ausente. **Proposta para aprovação:** rota e credencial SMTP2GO exclusivas para Calunaty, seguindo a plataforma atual. Antes da virada, verificar limites/custo, alinhamento SPF/DKIM/DMARC e entrega real em Gmail e Outlook. O hostname público de entrada já existe e precisa de ensaio externo de recebimento antes da troca.

## 5. Central de IA

A **VM 117 [central-ia - pve02]** opera a Central LiteLLM. A partir da CT 104 [mail-core - pve02], `https://ia.wxdev.com.br/health/liveliness` e o endereço interno `http://172.31.37.72:4401/health/liveliness` retornaram **200**. `GET /v1/models` sem credencial retornou **401**. As rotas de inferência retornaram **405** com GET, como esperado para endpoints POST. Nenhuma requisição de inferência foi feita nesta etapa.

| Contrato | Configuração |
| --- | --- |
| OpenAI compatível | Base `https://ia.wxdev.com.br/v1`, `POST /v1/chat/completions`, JSON com `model` e `messages`, resposta em `choices[0].message.content`. |
| Anthropic compatível | `POST https://ia.wxdev.com.br/v1/messages`, JSON com `model`, `max_tokens` e `messages`. |
| Autenticação | Chave virtual LiteLLM exclusiva da aplicação por `Authorization: Bearer`; modelo permitido e orçamento definidos na Central. Chave protegida no cofre existente. |

O formato OpenAI é compatível com o `AiModel` do Stalwart, mas o recurso nativo depende de licença Enterprise e está desativado nesta instalação. **Proposta para M5:** usar o worker previsto no PRD com a Central, salvo se a licença e o isolamento forem comprovados antes. Reservar chave própria, validar um prompt sintético sem dados de e-mail e documentar modelo, retenção, finalidade e recorte do texto. Nenhuma chave foi criada ou reutilizada. [AiModel do Stalwart](https://stalw.art/docs/server/ai-models/), [chaves virtuais LiteLLM](https://docs.litellm.ai/docs/proxy/api_key_auth) e [API Anthropic no LiteLLM](https://docs.litellm.ai/docs/proxy/client_setup/claude_code).

## 6. Roundcube e cron

A CT 203 [roundcube-calunaty-ct - pve01] executa Apache, Roundcube **1.6.20**, PHP **8.2.35** e MariaDB. O VirtualHost interno tem `ServerName webmail.calunaty.com.br` e `DocumentRoot /var/www/html/roundcube`. O plugin instalado está em `ccf2bf4`.

| Evidência | Resultado observado |
| --- | --- |
| Leitura seletiva de `config/config.inc.php` | `imap_host=ssl://imap.kinghost.net:993`, `smtp_host=ssl://smtp.kinghost.net:465`, `junk_mbox=INBOX.Junk`. `default_host` e `default_port` ausentes. |
| Plugins ativos | `archive`, `zipdownload`, `newmail_notifier`, `markasjunk`, `identity_select` e `calunaty_plus`. Arquivos do `markasjunk` presentes. |
| Comparação HTTP | URL pública com título `Webmail calunaty.com.br` e marca KingHost. Origem local com o mesmo Host HTTP retorna `Calunaty Webmail :: Bem-vindo ao Calunaty Webmail`. Confirmar como os usuários chegam na instalação personalizada antes de definir sua URL final. |
| `/var/spool/cron/crontabs/root` | `* * * * * /usr/bin/php /var/www/html/roundcube/plugins/calunaty_plus/calunaty_cron.php >> /var/log/calunaty_cron.log 2>&1` |
| Log em `/var/log/calunaty_cron.log` | Exemplo `[2026-12-19 23:20:02] Calunaty Plus cron completed.` (UTC). O cron imprime essa linha após chamar `cron_process()`, sem contadores. A configuração local do plugin está sem usuário e senha IMAP administrativos. O código devolve `null` nessa condição e pula as operações dependentes de conexão. |
| Código em `ccf2bf4` | `find_matching_messages()` e `cron_find_matching()` têm a busca por `FROM "@dominio"`. `cron_get_user_storage()` consulta `default_host`, com `localhost` como padrão, embora a configuração efetiva use `imap_host`. |

## 7. Riscos e recomendação para M1

**NO-GO para M1 e para a troca de MX.** O inventário do painel está registrado. A virada continua condicionada ao piloto, ao teste de entregabilidade e às decisões sobre recebimento e retenção.

1. **Caixas e regras de recebimento.** Decidir como preservar o histórico das três caixas desativadas sem reativar acesso indevidamente e como tratar o Pega-Tudo e `custos@`. Validar as duas cópias para `automacao@` e o alias `rh@`. Reconciliar o uso do plano com a listagem do domínio, medir o volume por pasta e identificar mensagens mantidas só em Thunderbird, Outlook e celulares.
2. **Ambiente compartilhado.** Confirmar com Cassiano se o isolamento desejado é o fluxo existente com `Domain` e relay exclusivo ou se exige um objeto `Tenant`. Definir como testar treino e regras sem alterar o comportamento dos outros domínios. A regra de trabalho é encaminhar spam sempre a Junk.
3. **Saída.** Aprovar rota SMTP2GO Calunaty e verificar que o provisionamento preserve a rota de relatórios e a da SuperForms. Testar entrega em Gmail e Outlook antes de publicar MX.
4. **Continuidade.** Ensaiar cópia e restauração, medir contagens de pastas, confirmar cópia externa e monitoramento. Planejar sync incremental após a troca e reconciliação de mensagens recebidas nos dois servidores em caso de rollback. Conferir automações dependentes de IMAP, incluindo o leitor de códigos de `calunaty@` e `automacao@`.
5. **Acesso e comunicação.** Confirmar URL final do Roundcube, estratégia de credenciais e comunicação da mudança aos usuários. Aprovar janela de MX, retenção da KingHost após a troca e meta de spam após duas semanas. O PRD sugere 30 dias e menos de 2 por dia, respectivamente, sujeitos à decisão de Cassiano.
6. **IA.** Aprovar o caminho de M5 após teste da chave dedicada, validação da privacidade e definição do recorte mínimo de conteúdo. Nenhuma mudança de IA é necessária para começar a correção local do plugin após a revisão de M0.
