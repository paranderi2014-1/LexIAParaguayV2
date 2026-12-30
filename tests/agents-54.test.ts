import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { registerTenantClient, startTestAppServer } from './test-helpers';

describe('Inventario Honesto de 54 Agentes, Verificación Antialucinación y Validador [COMPLETAR]', () => {
  let srv: Awaited<ReturnType<typeof startTestAppServer>>;

  before(async () => {
    srv = await startTestAppServer();
  });

  after(async () => {
    await srv.close();
  });

  it('expone catálogo de 54 agentes con contrato real (entrada/salida/estado) y sin falsas certificaciones', async () => {
    const { getVerifiedAgentCatalog, getAgentsVerificationSummary } = await import(
      '../server/agentsRegistry'
    );

    const catalogOffline = getVerifiedAgentCatalog({ aiHealthy: false, dbPersistent: false });
    assert.equal(catalogOffline.length, 54);
    for (const agent of catalogOffline) {
      assert.ok(agent.expectedInput.length > 5);
      assert.ok(agent.expectedOutput.length > 5);
      assert.ok(agent.sharedService.length > 3);
      assert.ok(
        [
          'operativo_verificado',
          'parcial',
          'en_pruebas',
          'bloqueado_por_dependencia',
          'no_requerido',
        ].includes(agent.verificationState)
      );
    }

    const summary = getAgentsVerificationSummary({ aiHealthy: false, dbPersistent: false });
    assert.equal(summary.totalCatalogAgents, 54);
    assert.ok(summary.blockedByDependencyCount > 0);
    assert.match(summary.certificationNotice, /no se declaran "54 agentes certificados/i);

    const anonRes = await fetch(`${srv.baseUrl}/api/agents/governance`);
    assert.equal(anonRes.status, 401);

    const workspaceAdmin = await registerTenantClient(srv.baseUrl, {
      email: 'admin.estudio@estudio.py',
      fullName: 'Dr. Admin Estudio',
      organizationName: 'Estudio Test Admin',
    });
    const deniedRes = await workspaceAdmin.request('/api/agents/governance');
    assert.equal(deniedRes.status, 403);
    assert.equal(deniedRes.json.code, 'FORBIDDEN_SUPER_ADMIN_ONLY');

    await srv.db.updateUserPlatformRole(workspaceAdmin.userId, 'SUPER_ADMIN');
    const res = await workspaceAdmin.request('/api/agents/governance');
    assert.equal(res.status, 200);
    const body = res.json;
    assert.equal(body.summary.totalCatalogAgents, 54);
    assert.equal(body.agents.length, 54);
    assert.ok(Array.isArray(body.paraguayProfiles));
    assert.equal(body.paraguayProfiles.length, 10);
  });

  it('planifica orquestación multiagente, detecta citas sin respaldo y valida campos [COMPLETAR] en /api/documents/validate', async () => {
    const { planMultiAgentExecution, verifyLegalResponse } = await import(
      '../server/orchestrator'
    );

    const plan = planMultiAgentExecution({
      query: 'Analiza el Acuerdo y Sentencia 123/2025 de la Sala Constitucional sobre amparo',
      materia: 'Constitucional',
      mode: 'Pro',
      hasDocument: false,
      hasExpediente: false,
      privateChunks: [],
    });
    assert.equal(plan.intent, 'jurisprudence_lookup');
    assert.ok(plan.selectedAgents.some((a) => a.catalogId === '#3'));

    const verification = verifyLegalResponse({
      responseText:
        'Conforme a la Ley 99999/2026 Art. 999 y el Acuerdo y Sentencia 8888/2026 corresponde hacer lugar.',
      materia: 'Penal',
      retrievedRefs: [],
      privateChunks: [],
    });
    assert.ok(verification.requiresOfficialVerification.length >= 2);
    assert.equal(verification.qualityChecks.noInventedRulingFlag, false);

    // Endpoint /api/documents/validate con sesión real debe funcionar determinísticamente incluso sin daemon IA activo
    const client = await registerTenantClient(srv.baseUrl, {
      email: 'validador@estudio.py',
      fullName: 'Dra. Patricia Gómez',
      organizationName: 'Gómez & Asociados',
    });

    const valRes = await client.request('/api/documents/validate', {
      method: 'POST',
      body: {
        docType: 'Demanda Laboral',
        materia: 'Laboral',
        draftText:
          'OBJETO: PROMOVER DEMANDA LABORAL. SEÑOR JUEZ: Abogado matrícula CSJ 4421 por [COMPLETAR: CI del actor]. HECHOS: Despido injustificado. DERECHO: Ley 213/93 Art. 87. PETITORIO: Solicito haga lugar.',
      },
    });
    assert.equal(valRes.status, 200);
    assert.equal(valRes.json.status, 'requiere_completar_campos');
    assert.deepEqual(valRes.json.missingPlaceholders, ['[COMPLETAR: CI del actor]']);
    assert.equal(valRes.json.formalChecklist.length, 5);
  });
});
