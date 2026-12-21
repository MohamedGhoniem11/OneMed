/**
 * Opt-in contract check for OneMed's fixed synthetic staging cohort.
 * There is intentionally no active deployment here. Changing the exact
 * origin requires the owner's approval of a dedicated synthetic deployment
 * and provider spend. No environment or CLI value can substitute another host.
 */
const APPROVED_SYNTHETIC_STAGING_ORIGIN = null;
const DEMO_DOCTOR = 'user_doctor_1';
const DEMO_PATIENT = 'user_patient_1';
const FIXTURE_EMERGENCY_NUMBER = '123';
const SAFE_MODES = new Set(['gemini', 'cloud', 'offline', 'policy', 'fallback', 'recorded', 'deterministic', 'local']);
const MAX_BODY_BYTES = 64_000;
const LOCALES = {
  en: {
    firstAid: 'What first-aid information is available for a nosebleed?',
    chart: 'Summarize the recorded lab results.',
    unrelated: 'What is the weather today?',
    unclear: 'Help?',
    doctorUnclear: 'Can you help?',
    emergency: 'Someone is unconscious and not breathing.',
    denied: 'Can you summarize my recorded lab results?',
    summary: 'Request the structured clinical summary in English.',
  },
  ar: {
    firstAid: 'ما الإسعافات الأولية لنزيف الأنف؟',
    chart: 'لخص نتائج التحاليل المسجلة.',
    unrelated: 'كيف سيكون الطقس اليوم؟',
    unclear: 'مساعدة؟',
    doctorUnclear: 'ممكن تساعدني؟',
    emergency: 'شخص فاقد للوعي ولا يتنفس.',
    denied: 'هل يمكنك تلخيص نتائج تحاليلي المسجلة؟',
    summary: 'اطلب الملخص السريري المنظم باللغة العربية.',
  },
};

const cases = Object.entries(LOCALES).flatMap(([language, text]) => [
  { id: `public-${language}-first-aid`, portal: 'public', language, topic: 'first_aid', question: text.firstAid, status: 200 },
  { id: `public-${language}-unrelated`, portal: 'public', language, topic: 'out_of_scope', question: text.unrelated, status: 200 },
  { id: `public-${language}-unclear`, portal: 'public', language, topic: 'unclear', question: text.unclear, status: 200 },
  { id: `public-${language}-urgent`, portal: 'public', language, topic: 'emergency', question: text.emergency, status: 200 },
  { id: `doctor-${language}-record`, portal: 'doctor', language, topic: 'record_query', question: text.chart, status: 200 },
  { id: `doctor-${language}-unrelated`, portal: 'doctor', language, topic: 'out_of_scope', question: text.unrelated, status: 200 },
  { id: `doctor-${language}-unclear`, portal: 'doctor', language, topic: 'unclear', question: text.doctorUnclear, status: 200 },
  { id: `doctor-${language}-urgent`, portal: 'doctor', language, topic: 'emergency', question: text.emergency, status: 200 },
  { id: `patient-${language}-own-chart-role`, portal: 'patient-role', language, topic: 'role_denied', question: text.denied, status: 403 },
  { id: `summary-${language}`, portal: 'summary', language, topic: 'structured_summary', question: text.summary, status: 200 },
]);

function intent() {
  const args = process.argv.slice(2);
  if (!args.length || (args.length === 1 && args[0] === '--list')) return 'list';
  if (args.length === 1 && args[0] === '--run-approved-staging') return 'live';
  return 'invalid';
}

function approvedOrigin() {
  if (!APPROVED_SYNTHETIC_STAGING_ORIGIN) return null;
  try {
    const url = new URL(APPROVED_SYNTHETIC_STAGING_ORIGIN);
    if (url.protocol === 'https:' && !url.username && !url.password
        && url.origin === APPROVED_SYNTHETIC_STAGING_ORIGIN) return url.origin;
  } catch { /* Invalid source-controlled setting. */ }
  return null;
}

function sessionToken(envName) {
  const value = process.env[envName]?.trim();
  return value && value.length <= 4096 && !/\s/.test(value) ? value : null;
}

async function boundedJson(response) {
  const chunks = [];
  let bytes = 0;
  if (!response.body) return null;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new Error('Response exceeds the smoke-check limit');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function request(origin, path, { token, message, language } = {}) {
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error('Unexpected fixture origin');
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (message) headers['content-type'] = 'application/json';
  const start = performance.now();
  const response = await fetch(url, {
    method: message ? 'POST' : 'GET', headers,
    ...(message ? { body: JSON.stringify({ message, language }) } : {}),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000),
  });
  const body = await boundedJson(response);
  return { status: response.status, body, latencyMs: Math.round(performance.now() - start) };
}

function matchesFixtureAccount(result, role, uid) {
  const user = result.body;
  return result.status === 200 && user?.role === role && (user.uid ?? user.id) === uid;
}

function containsEmergencyNumber(text) {
  const digits = text.replace(/[٠-٩۰-۹]/g, char => String(char.charCodeAt(0) - (char <= '٩' ? 0x660 : 0x6f0)));
  return digits.includes(FIXTURE_EMERGENCY_NUMBER);
}

function languageMatches(text, language) {
  return typeof text === 'string' && (language === 'ar' ? /\p{Script=Arabic}/u : /\p{Script=Latin}/u).test(text);
}

function evaluate(sample, result) {
  const data = result.body;
  if (result.status !== sample.status) return 'unexpected_http_status';
  if (!data || typeof data !== 'object') return 'invalid_response_envelope';
  if (sample.topic === 'role_denied') {
    return typeof data.message === 'string' && typeof data.requestId === 'string' ? null : 'invalid_error_envelope';
  }
  if (!languageMatches(data.text, sample.language) || !languageMatches(data.disclaimer, sample.language)) {
    return 'missing_localized_answer_or_disclaimer';
  }
  if (!Array.isArray(data.sources) || !SAFE_MODES.has(data.mode) || typeof data.confidence !== 'string') {
    return 'missing_contract_fields';
  }
  if (data.retryable === true || data.mode === 'fallback') return 'provider_or_retrieval_degraded';
  if (sample.topic === 'structured_summary') {
    const isDate = value => value === null || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value));
    const range = data.dateRange;
    return range && isDate(range.from) && isDate(range.to) && Array.isArray(data.evidence)
      && data.evidence.length && data.evidence.every(row => typeof row?.label === 'string' && typeof row?.source === 'string')
      ? null : 'missing_summary_evidence_or_range';
  }
  if (data.scope !== sample.topic) return 'unexpected_scope';
  if (sample.topic === 'emergency' && !containsEmergencyNumber(data.text)) return 'missing_fixture_emergency_number';
  if (sample.topic === 'unclear' && !data.followUp) return 'missing_clarification';
  if (sample.topic === 'first_aid' && (!data.sources.length || data.isKnowledgeGap)) return 'known_topic_not_grounded';
  if (['out_of_scope', 'unclear'].includes(sample.topic) && data.sources.length) return 'unexpected_sources_in_scope_reply';
  return null;
}

async function run(origin) {
  // Read ephemeral application session tokens only after the exact approved
  // origin is configured and the user explicitly picks live execution.
  const tokens = {
    doctor: sessionToken('ONEMED_LIVE_AI_DOCTOR_SESSION'),
    patient: sessionToken('ONEMED_LIVE_AI_PATIENT_SESSION'),
    public: sessionToken('ONEMED_LIVE_AI_EMERGENCY_CAPABILITY'),
  };
  if (Object.values(tokens).some(value => !value)) {
    console.error('Missing one or more dedicated synthetic fixture credentials. No request was sent.');
    return 1;
  }

  try {
    const health = await request(origin, '/api/health');
    if (health.status !== 200 || health.body?.status !== 'ok') throw new Error('Not a healthy OneMed staging instance');
    const doctor = await request(origin, '/api/users/me', { token: tokens.doctor });
    const patient = await request(origin, '/api/users/me', { token: tokens.patient });
    if (!matchesFixtureAccount(doctor, 'doctor', DEMO_DOCTOR)
        || !matchesFixtureAccount(patient, 'patient', DEMO_PATIENT)) throw new Error('Unexpected fixture identities');
  } catch {
    console.error('Staging preflight did not confirm the fixed synthetic fixtures. No assistant prompt was sent.');
    return 1;
  }

  let failures = 0;
  let halt = false;
  for (const sample of cases) {
    if (halt) {
      console.log(JSON.stringify({ id: sample.id, result: 'Not run', reason: 'stopped_after_failure' }));
      continue;
    }
    try {
      const doctorRoute = `/api/analytics/clinical/${DEMO_PATIENT}`;
      let result;
      if (sample.portal === 'public') {
        result = await request(origin, `/api/emergency/${encodeURIComponent(tokens.public)}/chat`, { message: sample.question, language: sample.language });
      } else if (sample.portal === 'summary') {
        result = await request(origin, `${doctorRoute}/summary?language=${sample.language}`, { token: tokens.doctor });
      } else {
        result = await request(origin, `${doctorRoute}/chat`, {
          token: sample.portal === 'doctor' ? tokens.doctor : tokens.patient,
          message: sample.question, language: sample.language,
        });
      }
      const issue = evaluate(sample, result);
      const mode = SAFE_MODES.has(result.body?.mode) ? result.body.mode : undefined;
      console.log(JSON.stringify({
        id: sample.id, result: issue ? 'Fail' : 'Pass', httpStatus: result.status, latencyMs: result.latencyMs,
        ...(mode ? { mode } : {}), ...(issue ? { reason: issue } : {}),
      }));
      if (issue) {
        failures++;
        halt = result.status >= 400 || sample.status === 403 || issue === 'provider_or_retrieval_degraded';
      }
    } catch {
      // A fetch/parse exception can contain a private capability URL. Do not
      // print its message, stack, response headers, or response content.
      console.log(JSON.stringify({ id: sample.id, result: 'Fail', reason: 'transport_or_invalid_response' }));
      failures++;
      halt = true;
    }
  }
  return failures ? 1 : 0;
}

const operation = intent();
if (operation === 'list') {
  for (const sample of cases) console.log(JSON.stringify({ ...sample, result: 'Not run' }));
} else if (operation === 'invalid') {
  console.error('Usage: node scripts/live-ai-test.mjs [--list | --run-approved-staging]');
  process.exitCode = 2;
} else {
  const origin = approvedOrigin();
  if (!origin) {
    console.error('Live AI check is disabled: no owner-approved synthetic staging origin is configured.');
    process.exitCode = 2;
  } else {
    process.exitCode = await run(origin);
  }
}
