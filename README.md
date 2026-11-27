# myCDrecords client

React, Vite e TypeScript. Interface em pt-BR.

```powershell
npm ci
npm run dev
```

Abrir `http://localhost:5173`, com a API em `localhost:3004`. Usar `localhost`, não `127.0.0.1`, para preservar o cookie de sessão. O endereço da API pode ser configurado por `VITE_API_URL`.

## Deploy EC2

O [Dockerfile](Dockerfile) compila com Node 24 e `VITE_API_URL=/api`, sem ler
o `.env` local, e serve apenas o build estático por Caddy. A API fica no mesmo
hostname HTTPS, preservando o cookie de sessão `SameSite=strict`; rotas internas
têm fallback de SPA e assets ausentes continuam retornando 404. Seguir o
[procedimento do piloto](../myCDrecords-API/README.md#piloto-aws-ec2-client-api-e-inferência-ml).
O pacote Python/laboratório não é publicado. As credenciais Spotify nunca
fazem parte do build; a liberação do catálogo exige a conferência das telas.

### Catálogo e proveniência

- Atualizar API e client juntos: a API aplica a migração aditiva `011-album-provenance` na inicialização; fazer backup atualizado do banco antes do deploy, sem remover volumes.
- Busca preserva `source`/`externalUrl`. Reviews, favoritos e itens de lista usam `album_source`/`album_external_url`. Essas informações acompanham as ações sem habilitar OAuth ou histórico.
- Registros legados sem origem confirmada mantêm IDs, ações e textos próprios. Seus metadados/capas ficam ocultos com “Fonte não confirmada”; não se deduz origem pelo formato do ID.
- A atribuição usa o [asset oficial completo](https://developer-assets.spotifycdn.com/images/guidelines/design/full-logo-framed.svg), sem redesenho, em placa clara fora da capa. A imagem depende desse CDN; falha é indicada explicitamente. Links externos são separados dos links internos e dos botões.
- Capas Spotify usam `contain`, sem recorte, efeitos, animação, vinil ou mosaicos. Os nomes completos permanecem acessíveis em telas pequenas.
- Resultados Spotify são substituídos por páginas de 12, com continuidade para o Spotify, sem acumular mais de 20 no conjunto. MusicBrainz conserva o carregamento incremental.
- Busca de faixas permanece independente, sem enriquecimento aproximado Spotify. Prévia de mosaico exige origem MusicBrainz confirmada e URL permitida; atividades de listas não reutilizam capa de origem não identificada.
- Recomendações e ML continuam independentes de Spotify; credenciais permanecem exclusivamente na API. As mudanças não representam aprovação do provedor nem substituem o [checklist de conformidade](../SPOTIFY-COMPLIANCE.md).

## Recomendações no feed

- O modo padrão continua no motor original. **Usar ML experimental no meu feed** seleciona `artist-bpr-fictional-v1`, treinado somente com perfis fictícios, mas aplicado privadamente às suas próprias notas, favoritos e artistas escolhidos.
- **Para você** é uma seção própria acima das atividades, com capas em uma única faixa rolável, em vez de uma coluna lateral.
- Para começar: ativar **Usar ML experimental no meu feed** no início ou em **Para você**. Em **Ajuste seu gosto**, selecionar artistas suportados, adicionar e salvar. Não depende da busca externa de artistas.
- A escolha fica salva na conta via API e vale após recarregar, navegar ou entrar em outro dispositivo. Depois da ativação, a caixa desaparece do feed e de Para você. Para desligar ou religar, abrir **Configurações → Recomendações** (`/settings/recommendations`).
- O antigo parâmetro `engine=ml` não ativa nem desativa o modelo. Como a versão anterior guardava a escolha apenas na URL, é preciso ativar uma vez para salvá-la na conta; não há migração de aceite presumido. A API precisa da migração aditiva 010 (aplicada na inicialização).
- Os 24 nomes suportados aparecem nas preferências do modo ML e em **Como escolhemos**. Estilos/gêneros não alimentam este modelo. A ativação da inferência não autoriza coleta ou treinamento.
- O vetor do perfil e o ranking ML não são salvos nem usados para retreinar. Falta de cobertura informa fallback; indisponibilidade mostra erro/retry. Não há dados Spotify, qualidade real comprovada ou modelo treinado com contas reais.
- **Piloto de recomendações com ML** abre um painel opcional, carregado somente quando expandido. Ele mostra o aviso público integral e a situação da própria conta.
- A adesão exige convite, coleta habilitada e confirmação desmarcada por padrão do aviso vigente. Cadastro e aceite de publicação de reviews não autorizam ML.
- A retirada pode ser solicitada mesmo quando a consulta de participação está indisponível por pausa da coleta. Falhas são exibidas, sem confirmar retirada ou adesão que a API não confirmou.
- Somente novas notas independentes elegíveis após adesão entram no piloto. O painel não importa histórico, envia texto de reviews ou publica modelos.

Configuração operacional, convites e elegibilidade pertencem à [API](https://github.com/Henrique-Montrezor/myCDrecords-API#readme). Treino e limitações estão no [pacote ML](https://github.com/Henrique-Montrezor/myCDrecords-ml#readme). Esses repositórios devem ser clonados como pastas irmãs para os comandos privados Node → Python.

O laboratório `/recommendations/lab` é sintético e somente de desenvolvimento, separado da sessão real. Ele não substitui o feed.

## Verificação

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

O ajuste de proveniência foi validado com 150 testes em 30 arquivos,
axe-core, lint, tipos e build. A suíte passou com `npm test -- --maxWorkers=2`.
As respostas são sintéticas; os testes não inscrevem contas reais nem ligam
coleta. Os avisos de Canvas do jsdom não interrompem a suíte e não comprovam
contraste visual.

A conferência visual deste ajuste em 375px/1280px continua pendente:
o navegador integrado falhou por timeout CDP em duas tentativas e o runner
Playwright local não estava instalado. Não foram adicionadas dependências.
Testes DOM não comprovam layout real. O servidor temporário foi encerrado;
nenhum perfil real ou conteúdo Spotify foi consultado nessa tentativa.
