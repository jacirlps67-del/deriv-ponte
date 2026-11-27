const http = require('http');
const WebSocket = require('ws');

const PORT = process.env.PORT || 10000;

function extrairAppIdNumerico(url) {
  const match = String(url || '').match(/app_id=(\d+)/);
  return match ? match[1] : '16929';
}

const server = http.createServer((req, res) => {
  if (req.url && req.url.startsWith('/test')) {
    const appId = extrairAppIdNumerico(req.url);
    const testeWs = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=' + appId, {
      perMessageDeflate: false
    });

    let finalizado = false;
    const responder = (status, msg) => {
      if (finalizado) return;
      finalizado = true;
      try { testeWs.close(); } catch (e) {}
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(msg);
    };

    const timer = setTimeout(() => responder(504, 'TIMEOUT: Deriv nao respondeu em 10s'), 10000);

    testeWs.on('open', () => {
      testeWs.send(JSON.stringify({ ping: 1 }));
    });

    testeWs.on('message', (data) => {
      clearTimeout(timer);
      responder(200, 'SUCESSO! Deriv respondeu via Frankfurt: ' + data.toString());
    });

    testeWs.on('unexpected-response', (request, response) => {
      clearTimeout(timer);
      responder(502, 'BLOQUEADO HTTP ' + response.statusCode + ' pela Deriv/Cloudflare');
    });

    testeWs.on('error', (err) => {
      clearTimeout(timer);
      responder(502, 'ERRO WS: ' + err.message);
    });
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Ponte Deriv Ativa v3');
});

const wss = new WebSocket.Server({ server });

wss.on('connection', (client, req) => {
  const appId = extrairAppIdNumerico(req.url);
  const upstream = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=' + appId, {
    perMessageDeflate: false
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

server.listen(PORT, () => console.log('Ponte v3 rodando na porta ' + PORT));
