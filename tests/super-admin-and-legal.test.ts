import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { createTestClient, registerTenantClient, startTestAppServer } from './test-helpers';

const EXPECTED_LEGAL_SHA256 =
  'e26497e7bc2eea06d460026006a79dfccb0a45e89d85497867463f8f9ab5962b';

describe('SUPER_ADMIN Único, Marco Legal Integral, Env Condicional y URLs Firmadas', () => {
  let srv: Awaited<ReturnType<typeof startTestAppServer>>;

  before(async () => {
    srv = await startTestAppServer();
  });

  after(async () => {
    await srv.close();
  });

  it('bootstrap SUPER_ADMIN es idempotente, respeta ADMIN_BOOTSTRAP_RESET y exige cambio de clave temporal', async () => {
    const { runSuperAdminBootstrap } = await import('../server/auth');
    const prevEnv = {
      ADMIN_BOOTSTRAP_EMAIL: process.env.ADMIN_BOOTSTRAP_EMAIL,
      ADMIN_BOOTSTRAP_PASSWORD: process.env.ADMIN_BOOTSTRAP_PASSWORD,
      ADMIN_FORCE_PASSWORD_CHANGE: process.env.ADMIN_FORCE_PASSWORD_CHANGE,
      ADMIN_BOOTSTRAP_RESET: process.env.ADMIN_BOOTSTRAP_RESET,
    };

    try {
      const testEmail = 'abgparanderi1@gmail.com';
      const initialPass = 'TempClaveBootstrap2026!';
      const newPass = 'DefinitivaSegura2026!';
      const resetPass = 'ResetDesdeEnv2026!';

      process.env.ADMIN_BOOTSTRAP_EMAIL = testEmail;
      process.env.ADMIN_BOOTSTRAP_PASSWORD = initialPass;
      process.env.ADMIN_FORCE_PASSWORD_CHANGE = 'true';
      process.env.ADMIN_BOOTSTRAP_RESET = 'false';

      // Primer bootstrap: crea el único SUPER_ADMIN
      const first = await runSuperAdminBootstrap();
      assert.equal(first.status, 'created');

      // Segundo bootstrap idempotente: no duplica ni sobrescribe
      const second = await runSuperAdminBootstrap();
      assert.equal(second.status, 'unchanged');

      // Login con clave temporal -> mustChangePassword = true
      const adminClient = createTestClient(srv.baseUrl);
      const loginTemp = await adminClient.request('/api/auth/login', {
        method: 'POST',
        body: { email: testEmail, password: initialPass },
      });
      assert.equal(loginTemp.status, 200);
      assert.equal(loginTemp.json.user.platformRole, 'SUPER_ADMIN');
      assert.equal(loginTemp.json.user.mustChangePassword, true);
      adminClient.csrfToken = loginTemp.json.csrfToken;

      // Mientras mustChangePassword sea true, se bloquea acceso admin
      const blockedAdmin = await adminClient.request('/api/admin/users');
      assert.equal(blockedAdmin.status, 403);
      assert.equal(blockedAdmin.json.code, 'PASSWORD_CHANGE_REQUIRED');

      // Clave antigua guardada en otra sesión se revoca tras cambio
      const oldSessionClient = createTestClient(srv.baseUrl);
      const secondLogin = await oldSessionClient.request('/api/auth/login', {
        method: 'POST',
        body: { email: testEmail, password: initialPass },
      });
      assert.equal(secondLogin.status, 200);

      // Cambio de contraseña
      const changed = await adminClient.request('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: initialPass, newPassword: newPass },
      });
      assert.equal(changed.status, 200);
      assert.equal(changed.json.user.mustChangePassword, false);
      adminClient.csrfToken = changed.json.csrfToken;

      // La sesión previa fue revocada
      const oldMe = await oldSessionClient.request('/api/auth/me');
      assert.equal(oldMe.json.authenticated, false);

      // Contraseña anterior ya no funciona
      const oldLogin = await createTestClient(srv.baseUrl).request('/api/auth/login', {
        method: 'POST',
        body: { email: testEmail, password: initialPass },
      });
      assert.equal(oldLogin.status, 401);

      // Nueva contraseña sí funciona
      const newLogin = await createTestClient(srv.baseUrl).request('/api/auth/login', {
        method: 'POST',
        body: { email: testEmail, password: newPass },
      });
      assert.equal(newLogin.status, 200);
      assert.equal(newLogin.json.user.mustChangePassword, false);

      // Sin ADMIN_BOOTSTRAP_RESET=true NO sobrescribe contraseña existente
      process.env.ADMIN_BOOTSTRAP_PASSWORD = resetPass;
      process.env.ADMIN_BOOTSTRAP_RESET = 'false';
      const noReset = await runSuperAdminBootstrap();
      assert.equal(noReset.status, 'unchanged');

      const stillNew = await createTestClient(srv.baseUrl).request('/api/auth/login', {
        method: 'POST',
        body: { email: testEmail, password: newPass },
      });
      assert.equal(stillNew.status, 200);

      // Con ADMIN_BOOTSTRAP_RESET=true SÍ restablece la contraseña
      process.env.ADMIN_BOOTSTRAP_RESET = 'true';
      const didReset = await runSuperAdminBootstrap();
      assert.equal(didReset.status, 'reset_and_promoted');

      const resetLogin = await createTestClient(srv.baseUrl).request('/api/auth/login', {
        method: 'POST',
        body: { email: testEmail, password: resetPass },
      });
      assert.equal(resetLogin.status, 200);

      // Protege al último SUPER_ADMIN contra degradación
      adminClient.cookie = resetLogin.headers.get('set-cookie')?.split(';')[0] || adminClient.cookie;
      adminClient.csrfToken = resetLogin.json.csrfToken;
      // Primero cambiamos la clave temporal si volvió a activarse
      if (resetLogin.json.user.mustChangePassword) {
        const ch2 = await adminClient.request('/api/auth/change-password', {
          method: 'POST',
          body: { currentPassword: resetPass, newPassword: newPass },
        });
        assert.equal(ch2.status, 200);
        adminClient.csrfToken = ch2.json.csrfToken;
      }
      const demoteLast = await adminClient.request(`/api/admin/users/${resetLogin.json.user.id}/role`, {
        method: 'PATCH',
        body: { platformRole: 'USER' },
      });
      assert.equal(demoteLast.status, 409);
      assert.equal(demoteLast.json.code, 'LAST_SUPER_ADMIN');
    } finally {
      process.env.ADMIN_BOOTSTRAP_EMAIL = prevEnv.ADMIN_BOOTSTRAP_EMAIL;
      process.env.ADMIN_BOOTSTRAP_PASSWORD = prevEnv.ADMIN_BOOTSTRAP_PASSWORD;
      process.env.ADMIN_FORCE_PASSWORD_CHANGE = prevEnv.ADMIN_FORCE_PASSWORD_CHANGE;
      process.env.ADMIN_BOOTSTRAP_RESET = prevEnv.ADMIN_BOOTSTRAP_RESET;
    }
  });

  it('protege rutas y alias administrativos (401 anónimo, 403 usuario/admin de estudio + log, 200 SUPER_ADMIN)', async () => {
    const protectedEndpoints = [
      '/api/panel',
      '/api/agents/governance',
      '/api/audit-trail',
      '/api/admin/check-access',
      '/api/admin/users',
      '/api/admin/legal-acceptances',
      '/api/admin/audit-logs',
      '/api/admin/env-status',
      '/api/audit',
      '/api/governance',
      '/api/ecosistema',
      '/api/automatizaciones',
      '/api/seguridad',
      '/api/integraciones',
    ];

    const anon = createTestClient(srv.baseUrl);
    for (const ep of protectedEndpoints) {
      const res = await anon.request(ep);
      assert.equal(res.status, 401, `Se esperaba 401 para anónimo en ${ep}`);
    }

    const wsAdmin = await registerTenantClient(srv.baseUrl, {
      email: 'workspace.admin@estudio.py',
      fullName: 'Admin Estudio Local',
      organizationName: 'Estudio Admin Local',
    });

    for (const ep of protectedEndpoints) {
      const res = await wsAdmin.request(ep);
      assert.equal(res.status, 403, `Se esperaba 403 para workspace admin en ${ep}`);
      assert.equal(res.json.code, 'FORBIDDEN_SUPER_ADMIN_ONLY');
    }

    // Normal/lectura tampoco accede
    await wsAdmin.request('/api/tenants/members', {
      method: 'POST',
      body: {
        email: 'abogado.normal@estudio.py',
        fullName: 'Abogado Normal',
        password: 'NormalUser2026!',
        role: 'abogado',
      },
    });
    const normalUser = createTestClient(srv.baseUrl);
    const loginNormal = await normalUser.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'abogado.normal@estudio.py', password: 'NormalUser2026!' },
    });
    assert.equal(loginNormal.status, 200);
    const normalDenied = await normalUser.request('/api/audit-trail');
    assert.equal(normalDenied.status, 403);

    // SUPER_ADMIN accede correctamente y ve auditoría de los 403 denegados
    const superClient = await registerTenantClient(srv.baseUrl, {
      email: 'super.check@lexiapy.com',
      fullName: 'Super Admin Verificador',
      organizationName: 'LexIAParaguay Core',
    });
    await srv.db.updateUserPlatformRole(superClient.userId, 'SUPER_ADMIN');

    for (const ep of protectedEndpoints) {
      const res = await superClient.request(ep);
      assert.equal(res.status, 200, `Se esperaba 200 para SUPER_ADMIN en ${ep}`);
    }

    const auditLogs = await superClient.request('/api/admin/audit-logs');
    assert.equal(auditLogs.status, 200);
    assert.ok(
      auditLogs.json.logs.some(
        (l: { category: string; statusCode: number }) =>
          l.category === 'acceso_denegado' && l.statusCode === 403
      ),
      'Deben registrarse los intentos 403 en platform_audit_logs'
    );
  });

  it('sirve Marco Legal íntegro con SHA-256 exacto, bloquea registro sin aceptación y exige re-aceptación', async () => {
    const docRes = await createTestClient(srv.baseUrl).request('/api/legal/document');
    assert.equal(docRes.status, 200);
    assert.equal(docRes.json.version, '2026-12-20');
    assert.equal(docRes.json.sha256, EXPECTED_LEGAL_SHA256);

    const computedSha = crypto
      .createHash('sha256')
      .update(Buffer.from(docRes.json.markdown, 'utf8'))
      .digest('hex');
    assert.equal(computedSha, EXPECTED_LEGAL_SHA256);

    // Registro sin checkbox aceptado -> 400
    const blockedReg = await createTestClient(srv.baseUrl).request('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'sin.aceptar@estudio.py',
        password: 'ClaveSegura2026!',
        fullName: 'Usuario Sin Aceptar',
        organizationName: 'Estudio Test',
        termsAccepted: false,
      },
    });
    assert.equal(blockedReg.status, 400);

    // Registro aceptado -> persiste en legal_acceptances con versión y SHA-256
    const okUser = await registerTenantClient(srv.baseUrl, {
      email: 'con.aceptacion@estudio.py',
      fullName: 'Dra. Aceptación Verificada',
      organizationName: 'Estudio Legal PY',
    });

    const superClient = await registerTenantClient(srv.baseUrl, {
      email: 'super.legal@lexiapy.com',
      fullName: 'Super Legal',
      organizationName: 'LexIA Legal',
    });
    await srv.db.updateUserPlatformRole(superClient.userId, 'SUPER_ADMIN');

    const acceptancesRes = await superClient.request('/api/admin/legal-acceptances');
    assert.equal(acceptancesRes.status, 200);
    const record = acceptancesRes.json.acceptances.find(
      (a: { userId: string }) => a.userId === okUser.userId
    );
    assert.ok(record, 'Debe existir registro en legal_acceptances');
    assert.equal(record.termsVersion, '2026-12-20');
    assert.equal(record.documentSha256, EXPECTED_LEGAL_SHA256);

    // Usuario creado sin aceptación vigente (miembro invitado) -> 403 TERMS_REACCEPTANCE_REQUIRED en /api/chat
    await okUser.request('/api/tenants/members', {
      method: 'POST',
      body: {
        email: 'invitado.sin.terminos@estudio.py',
        fullName: 'Invitado Sin Términos',
        password: 'PasswordInvitado2026!',
        role: 'abogado',
      },
    });
    const invited = createTestClient(srv.baseUrl);
    const loginInv = await invited.request('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'invitado.sin.terminos@estudio.py',
        password: 'PasswordInvitado2026!',
      },
    });
    assert.equal(loginInv.status, 200);
    assert.equal(loginInv.json.user.termsUpToDate, false);
    invited.csrfToken = loginInv.json.csrfToken;

    const chatBlocked = await invited.request('/api/chat', {
      method: 'POST',
      body: { message: 'Consulta de prueba', materia: 'Civil' },
    });
    assert.equal(chatBlocked.status, 403);
    assert.equal(chatBlocked.json.code, 'TERMS_REACCEPTANCE_REQUIRED');

    // Aceptar términos vía POST /api/legal/accept desbloquea el estado
    const acceptNow = await invited.request('/api/legal/accept', {
      method: 'POST',
      body: { accepted: true, termsVersion: '2026-12-20' },
    });
    assert.equal(acceptNow.status, 200);
    assert.equal(acceptNow.json.user.termsUpToDate, true);

    const meAfter = await invited.request('/api/auth/me');
    assert.equal(meAfter.json.user.termsUpToDate, true);
  });

  it('usa defaults seguros en memoria sin exigir env locales, no filtra secretos y verifica tokens firmados', async () => {
    const envCfg = await import('../server/envConfig');
    const storage = await import('../server/objectStorage');

    const saved = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      SESSION_SECRET: process.env.SESSION_SECRET,
      ADMIN_BOOTSTRAP_PASSWORD: process.env.ADMIN_BOOTSTRAP_PASSWORD,
    };

    try {
      const fakeSecretKey = 'FAKE_GEMINI_SECRET_VALUE_SHOULD_NEVER_LEAK_999';
      const fakeAdminPwd = 'FAKE_ADMIN_PWD_SHOULD_NEVER_LEAK_888';
      process.env.GEMINI_API_KEY = fakeSecretKey;
      process.env.ADMIN_BOOTSTRAP_PASSWORD = fakeAdminPwd;

      const validation = envCfg.validateConditionalEnv();
      assert.equal(validation.missingRequiredVars.length, 0);
      assert.equal(validation.effectiveAiMode, 'gemini');
      assert.equal(envCfg.getRateLimitAiPerMinute(), envCfg.DEFAULT_RATE_LIMIT_AI_PER_MINUTE);
      assert.equal(envCfg.getRateLimitApiPerMinute(), envCfg.DEFAULT_RATE_LIMIT_API_PER_MINUTE);
      assert.equal(envCfg.getMaxUploadBytes(), envCfg.DEFAULT_MAX_UPLOAD_BYTES);

      // Ningún endpoint público o admin debe filtrar valores secretos
      const healthText = (await createTestClient(srv.baseUrl).request('/api/health')).text;
      const readyText = (await createTestClient(srv.baseUrl).request('/api/ready')).text;

      const superClient = await registerTenantClient(srv.baseUrl, {
        email: 'super.env@lexiapy.com',
        fullName: 'Super Env',
        organizationName: 'LexIA Env',
      });
      await srv.db.updateUserPlatformRole(superClient.userId, 'SUPER_ADMIN');
      const envStatusText = (await superClient.request('/api/admin/env-status')).text;

      for (const bodyText of [healthText, readyText, envStatusText]) {
        assert.ok(!bodyText.includes(fakeSecretKey), 'Se filtró GEMINI_API_KEY');
        assert.ok(!bodyText.includes(fakeAdminPwd), 'Se filtró ADMIN_BOOTSTRAP_PASSWORD');
        assert.ok(!bodyText.includes(saved.SESSION_SECRET || ''), 'Se filtró SESSION_SECRET');
      }

      // Tokens firmados de descarga: válido para propietario, inválido si se altera o cambia tenant
      const signed = storage.createSignedDownloadToken({
        tenantId: 'tenant-a',
        docId: 'doc-123',
        storageKey: 'tenant-a/file.pdf',
        ttlSeconds: 120,
      });
      assert.equal(
        storage.verifySignedDownloadToken({
          token: signed.token,
          tenantId: 'tenant-a',
          docId: 'doc-123',
          storageKey: 'tenant-a/file.pdf',
        }),
        true
      );
      assert.equal(
        storage.verifySignedDownloadToken({
          token: signed.token,
          tenantId: 'tenant-b',
          docId: 'doc-123',
          storageKey: 'tenant-a/file.pdf',
        }),
        false
      );
      assert.equal(
        storage.verifySignedDownloadToken({
          token: signed.token.slice(0, -2) + '00',
          tenantId: 'tenant-a',
          docId: 'doc-123',
          storageKey: 'tenant-a/file.pdf',
        }),
        false
      );
    } finally {
      Object.entries(saved).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });
});
