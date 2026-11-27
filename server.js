const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 10000;

let configAtiva = {
  host: 'wss://green.derivws.com/websockets/v3',
  headers: {
    'Origin': 'https://app.deriv.com',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  }
};

function extrairAppId(url) {
  const match = String(url || '').match(/app_id=([a-zA-Z0-9]+)/);
  return match ? match[1] : '3550B1VrZCOcT70QExbrz';
}

function testarAlvo(nome, host, headers, appId) {
  return new Promise((resolve) => {
    const ws = new WebSocket(host + '?app_id=' + appId, {
      perMessageDeflate: false,
      headers: headers
    });

    let fim = false;
    const concluir = (ok, detalhe) => {
      if (fim) return;
      fim = true;
      try { ws.close(); } catch (e) {}
      resolve({ nome, host, headers, ok, detalhe });
    };

    const timer = setTimeout(() => concluir(false, 'TIMEOUT 8s'), 8000);

    ws.on('open', () => ws.send(JSON.stringify({ ping: 1 })));
    ws.on('message', (data) => {
      clearTimeout(timer);
      concluir(true, 'OK -> ' + data.toString());
    });
    ws.on('unexpected-response', (req, res) => {
      clearTimeout(timer);
      concluir(false, 'HTTP ' + res.statusCode);
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      concluir(false, 'ERRO: ' + err.message);
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url && req.url.startsWith('/test')) {
    const appId = extrairAppId(req.url);
    const ua = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    };
    const uaOrigin = { ...ua, 'Origin': 'https://app.deriv.com' };

    const resultados = await Promise.all([
      testarAlvo('1. ws.derivws (sem Origin)', 'wss://ws.derivws.com/websockets/v3', ua, appId),
      testarAlvo('2. ws.derivws (com Origin)', 'wss://ws.derivws.com/websockets/v3', uaOrigin, appId),
      testarAlvo('3. green.derivws (com Origin)', 'wss://green.derivws.com/websockets/v3', uaOrigin, appId),
      testarAlvo('4. blue.derivws (com Origin)', 'wss://blue.derivws.com/websockets/v3', uaOrigin, appId)
    ]);

    const vencedor = resultados.find((r) => r.ok);
    if (vencedor) {
      configAtiva = { host: vencedor.host, headers: vencedor.headers };
    }

    const linhas = resultados.map((r) => r.nome + ': ' + r.detalhe).join('\n');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('APP_ID testado: ' + appId + '\n\n' + linhas);
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Ponte Deriv Ativa v4 | Rota ativa: ' + configAtiva.host);
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (client, req) => {
  const appId = extrairAppId(req.url);
  const upstream = new WebSocket(configAtiva.host + '?app_id=' + appId, {
    perMessageDeflate: false,
    headers: configAtiva.headers
  });

  const fila = [];
  upstream.on('open', () => {
    while (fila.length > 0) upstream.send(fila.shift());
  });
  upstream.on('message', (data, isBinary) => {
    if (client.readyState === WebSocket.OPEN) client.send(isBinary ? data : data.toString());
  });
  upstream.on('close', (code, reason) => {
    if (client.readyState === WebSocket.OPEN) client.close(code || 1000, reason ? reason.toString() : '');
  });
  upstream.on('error', (err) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ error: { code: 'BRIDGE_ERROR', message: err.message } }));
      client.close(1011, err.message);
    }
  });

  client.on('message', (data, isBinary) => {
    const payload = isBinary ? data : data.toString();
    if (upstream.readyState === WebSocket.OPEN) upstream.send(payload);
    else fila.push(payload);
  });
  client.on('close', () => {
    if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close();
  });
});

server.listen(PORT, () => console.log('Ponte v4 rodando na porta ' + PORT));
