import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { registerTenantClient, startTestAppServer } from './test-helpers';

describe('Gemini Interactions API, RAG Normativo Oficial y Degradación 503', () => {
  let srv: Awaited<ReturnType<typeof startTestAppServer>>;

  before(async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.API_KEY;
    srv = await startTestAppServer();
  });

  after(async () => {
    await srv.close();
  });

  it('expone salud de Gemini sin exigir Ollama ni variables locales de infraestructura', async () => {
    const { getAllProvidersHealth, resolveAIProvider } = await import('../server/aiProvider');
    const provider = resolveAIProvider();
    assert.equal(provider.id, 'gemini');
    const health = await getAllProvidersHealth();
    assert.equal(health.activeProvider, 'gemini');
    assert.equal(health.gemini.status, 'disabled');
    assert.equal(health.gemini.googleSearchGrounding, true);
    assert.ok(health.gemini.configuredModel.length > 0);
  });

  it('importa fuente oficial paraguaya, rechaza dominios no oficiales e indexa documento privado en memoria', async () => {
    const client = await registerTenantClient(srv.baseUrl, {
      email: 'rag.owner@estudio.py',
      fullName: 'Dr. Nicolás Duarte',
      organizationName: 'Duarte & Cía',
    });

    const imp = await client.request('/api/normative/import', {
      method: 'POST',
      body: {
        sourceName: 'BACN – Leyes Paraguayas',
        url: 'https://www.bacn.gov.py/leyes-paraguayas/ejemplo-7021',
        docType: 'Ley Nacional',
        ley: 'Ley 7021/2022',
        numero: 'Art. 45',
        titulo: 'Principio de Transparencia en Contrataciones',
        estado: 'Vigente',
        contenido:
          'Los procedimientos de suministro y contrataciones públicas deberán publicarse íntegramente en el portal de la DNCP.',
      },
    });
    assert.equal(imp.status, 201);
    assert.ok(imp.json.source.sha256);

    const badImp = await client.request('/api/normative/import', {
      method: 'POST',
      body: {
        sourceName: 'Blog no oficial',
        url: 'https://ejemplo-no-oficial.com/ley',
        docType: 'Ley',
        ley: 'Ley 1/99',
        numero: 'Art. 1',
        titulo: 'Prueba',
        estado: 'Vigente',
        contenido: 'Texto largo de prueba no oficial suficientemente extenso.',
      },
    });
    assert.equal(badImp.status, 400);

    const ocr = await client.request('/api/documents/ocr-extract', {
      method: 'POST',
      body: {
        fileName: 'contrato_alquiler.txt',
        rawText:
          'CONTRATO DE LOCACIÓN EN ASUNCIÓN. Canon mensual pactado en Gs. 4.500.000 pagadero del 1 al 5 de cada mes.',
        expedienteRef: 'Exp. 88/2026',
        autoIndex: true,
      },
    });
    assert.equal(ocr.status, 200);
    assert.equal(ocr.json.ocrMethod, 'plain_text');
    assert.ok(ocr.json.indexedDoc?.docId);
  });

  it('responde HTTP 503 controlado AI_PROVIDER_UNAVAILABLE cuando falta GEMINI_API_KEY', async () => {
    const client = await registerTenantClient(srv.baseUrl, {
      email: 'offline.ai@estudio.py',
      fullName: 'Dra. Elena Rojas',
      organizationName: 'Rojas Legal',
    });

    const res = await client.request('/api/chat', {
      method: 'POST',
      body: {
        materia: 'Civil',
        mode: 'Fast',
        messages: [{ role: 'user', text: 'Consulta sin clave Gemini configurada' }],
      },
    });
    assert.equal(res.status, 503);
    assert.ok(['MISSING_API_KEY', 'AI_PROVIDER_UNAVAILABLE'].includes(res.json.code));
  });
});
