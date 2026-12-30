import dotenv from 'dotenv';
import { getAllProvidersHealth, resolveAIProvider } from '../server/aiProvider';

dotenv.config();

async function main() {
  console.log('=== Benchmark IA (Gemini Interactions API) — LexIAParaguay ===');
  const health = await getAllProvidersHealth();
  console.log('Proveedor activo:', health.activeProvider);
  console.log('Estado Gemini:', JSON.stringify(health.gemini, null, 2));

  if (health.gemini.status !== 'ok') {
    console.warn('\nNo se pudo completar la prueba de inferencia porque GEMINI_API_KEY no está configurada.');
    console.warn('Detalle:', health.gemini.detail);
    process.exit(2);
  }

  const provider = resolveAIProvider();
  const prompt =
    'Indica brevemente cuántos días de preaviso corresponden en Paraguay por 3 años de antigüedad según Art. 87 del Código del Trabajo.';

  const t0 = Date.now();
  const res = await provider.generateText({
    mode: 'Fast',
    useGoogleSearch: true,
    systemInstruction:
      'Responde en castellano jurídico conciso citando únicamente normas paraguayas vigentes.',
    prompt,
    endpoint: 'benchmark:ai',
  });
  const totalMs = Date.now() - t0;

  const tEmb = Date.now();
  const vec = await provider.embed(prompt);
  const embMs = Date.now() - tEmb;

  console.log('\n--- Resultado de Benchmark ---');
  console.log(`Modelo chat: ${res.modelUsed}`);
  console.log(`Latencia chat: ${totalMs} ms`);
  console.log(`Google Search grounded: ${res.searchGrounded} (${res.webSources.length} fuentes)`);
  console.log(`Longitud respuesta: ${res.text.length} caracteres`);
  console.log(`Vista previa: ${res.text.slice(0, 220)}...`);
  console.log(
    vec
      ? `Embeddings (${health.gemini.embedModel}): OK (${vec.length} dimensiones en ${embMs} ms)`
      : `Embeddings (${health.gemini.embedModel}): No disponible`
  );
}

main().catch((err) => {
  console.error('Error en benchmark-ai:', err instanceof Error ? err.message : err);
  process.exit(1);
});
