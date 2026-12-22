# Legendary Design Express (LGD Design Express)

Editor de imagens e vídeos **100% client-side** desenvolvido com React, TypeScript, Vite e Tailwind CSS.  
Todo o processamento acontece diretamente no navegador do usuário — **sem backend**, **sem chaves de API** e **sem dependência de Google Cloud ou API do Gemini**.

## Ferramentas incluídas

- **Crop** (`react-image-crop`): recorte em PNG/JPG/WebP, rotação (`-90°`, `+90°`, `180°`), proporções livre ou fixa (`1:1`, `4:5`, `16:9`, `9:16`), presets rápidos (`Post 1080×1080`, `Retrato 1080×1350`, `Stories 1080×1920`, `Capa do LinkedIn 1584×396`, `YouTube 1280×720`) e exportação em PNG.
- **Size** (`browser-image-compression` + `JSZip`): compressão em lote, rotação individual, escolha de qualidade e largura máxima, saída em WebP/JPG/PNG, comparador antes/depois deslizante, tamanho em KB, porcentagem de redução e download em `.zip`.
- **Ajustar imagem**: controles rápidos e sliders para **Brilho**, **Contraste**, **Saturação** e **Levels** (Preto, Gamma e Branco) com histograma em tempo real, **Auto Levels**, atalhos de estilo e exportação em resolução original.
- **Magic Text** (`Tesseract.js`): OCR 100% offline em português (`por`), inglês (`eng`), espanhol (`spa`) e `PT + EN`. Os arquivos do worker, core e idiomas já ficam em `public/tesseract/`, sem depender de CDN.
- **GIF Converter** (`gifenc`): cria GIFs animados a partir de várias imagens, com reordenação por arrastar-e-soltar ou teclado, duração por quadro, largura, modo de enquadramento, loop e prévia animada.
- **Vídeo ⇄ GIF** (`gifenc` + `gifuct-js` + `mp4-muxer` / WebCodecs): converte vídeos (`MP4`, `WebM`, `MOV`) em GIF animado com corte de início/fim e FPS, e transforma GIFs animados em vídeo **MP4 (H.264)** real no navegador (com fallback nativo para `MediaRecorder` em MP4).

## Recursos gerais

- **PWA com suporte offline** (`vite-plugin-pwa`), pronto para instalar no desktop e celular.
- **Entrada flexível**: clique, arrastar-e-soltar e `Ctrl+V` / `Cmd+V`.
- **Fluxo entre ferramentas**: envie resultados direto de uma aba para outra sem novo upload.
- **Modo claro/escuro** com preferência salva em `localStorage`.

---

## Requisitos locais

- **Node.js 20+** (recomendado 20 LTS ou 22 LTS)
- **npm 10+**

Nenhuma variável de ambiente ou arquivo `.env` é necessário.

## Rodar localmente

```bash
npm install
npm run dev
```

O app ficará disponível em `http://localhost:3000`.

## Gerar o build estático

```bash
npm run lint
npm run build
```

A pasta final pronta para publicação será gerada em **`dist/`**, contendo:
- `index.html`, JS e CSS otimizados em `assets/`
- Service Worker (`sw.js`) e manifesto (`manifest.webmanifest`)
- Logos, ícones PWA (`pwa-*.png`, `apple-touch-icon.png`, `icon.svg`)
- Arquivos locais do Tesseract em `tesseract/` (worker, core e idiomas)
- Regras de roteamento SPA (`_redirects`) e cabeçalhos de cache/segurança (`_headers`)

Para testar localmente o build final antes de publicar:

```bash
npm run preview
```

---

## Publicar no Netlify

O repositório já inclui `netlify.toml`, `public/_redirects` e `public/_headers`.

### Opção 1: Via Git (recomendado)
1. Suba este projeto para um repositório no GitHub, GitLab ou Bitbucket.
2. Acesse [app.netlify.com](https://app.netlify.com/) e clique em **Add new site → Import an existing project**.
3. Selecione o repositório.
4. O Netlify detectará automaticamente o `netlify.toml`:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
   - **Node version:** `20`
   - **Environment variables:** deixe vazio (não há chaves de API).
5. Clique em **Deploy site**.

### Opção 2: Upload manual (arrastar e soltar)
1. Rode `npm install && npm run build` na sua máquina.
2. Em [app.netlify.com/drop](https://app.netlify.com/drop), arraste a pasta **`dist/`** inteira para a área de upload.
3. O site estará no ar em poucos segundos.

---

## Publicar no Cloudflare Pages

O repositório já inclui `public/_redirects` e `public/_headers`, ambos reconhecidos nativamente pelo Cloudflare Pages.

### Opção 1: Via Git (recomendado)
1. Suba este projeto para um repositório no GitHub ou GitLab.
2. Acesse o painel da Cloudflare → **Workers & Pages → Create → Pages → Connect to Git**.
3. Selecione o repositório e configure:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Variável de ambiente opcional:** `NODE_VERSION = 20` (nenhuma chave de API é necessária).
4. Clique em **Save and Deploy**.

### Opção 2: Upload direto (Direct Upload)
1. Rode `npm install && npm run build` na sua máquina.
2. No painel da Cloudflare → **Workers & Pages → Create → Pages → Upload assets**.
3. Dê um nome ao projeto e envie o conteúdo da pasta **`dist/`** (ou compactado em `.zip`).
4. Clique em **Deploy site**.

> Todos os arquivos individuais em `dist/` (incluindo os módulos locais do Tesseract) ficam abaixo de 5 MB, bem dentro do limite de 25 MiB por arquivo do Cloudflare Pages.

---

## Notas sobre hospedagem e compatibilidade

- **HTTPS obrigatório para PWA/Clipboard**: Netlify e Cloudflare Pages já fornecem HTTPS automaticamente, garantindo funcionamento do Service Worker offline, instalação do PWA e cópia para área de transferência.
- **GIF → MP4**: utiliza WebCodecs (`VideoEncoder` H.264) com fallback para `MediaRecorder` (`video/mp4`). Recomendado usar Chrome, Edge ou Safari atualizado.
- **Atualização do PWA**: `sw.js` e `manifest.webmanifest` são servidos com `Cache-Control: no-cache` para que novas versões sejam detectadas rapidamente pelos navegadores.

---

**LGD LAB by Legendary**
