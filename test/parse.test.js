
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(ROOT, 'fixtures');
const EXPECTED_FILE = path.join(FIXTURES, 'expected.json');
const CODE_FILE = path.join(ROOT, 'Code.gs');

// Load expected results
const expected = JSON.parse(fs.readFileSync(EXPECTED_FILE, 'utf8'));

// Load Code.gs without modifying it
const context = {
  Logger: {
    log: () => {},
    clear: () => {}
  }
};

vm.createContext(context);

vm.runInContext(
  fs.readFileSync(CODE_FILE, 'utf8'),
  context,
  { filename: 'Code.gs' }
);

if (
  typeof context.parseIRCTCBody !== 'function' ||
  typeof context.parseKSRTCBody !== 'function'
) {
  throw new Error('Parser functions could not be loaded from Code.gs');
}

// Decode quoted-printable content
function decodeQuotedPrintable(input) {
  input = input.replace(/=\r?\n/g, '');

  const bytes = [];

  for (let i = 0; i < input.length; i++) {
    if (
      input[i] === '=' &&
      /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))
    ) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const char = String.fromCodePoint(input.codePointAt(i));
      bytes.push(...Buffer.from(char, 'utf8'));

      if (char.length === 2) i++;
    }
  }

  return Buffer.from(bytes).toString('utf8');
}

// Extract and decode the first text/plain MIME part

function extractPlainText(raw) {
  const marker = '===BODY===';
  const markerIndex = raw.indexOf(marker);

  if (markerIndex === -1) {
    throw new Error('BODY marker not found');
  }

  const mime = raw
    .slice(markerIndex + marker.length)
    .replace(/\r\n/g, '\n');

  const contentTypeMatch = /Content-Type:\s*text\/plain\b/i.exec(mime);

  if (!contentTypeMatch) {
    throw new Error('text/plain MIME part not found');
  }

  const headerStart = contentTypeMatch.index;

  // Find the closest multipart boundary declared before this part
  const precedingHeaders = mime.slice(0, headerStart);
  const boundaryMatches = [
    ...precedingHeaders.matchAll(/boundary\s*=\s*"?([^";\s]+)"?/gi)
  ];

  if (boundaryMatches.length === 0) {
    throw new Error('MIME boundary not found');
  }

  const boundary = boundaryMatches[boundaryMatches.length - 1][1];

  const headerEnd = mime.indexOf('\n\n', headerStart);

  if (headerEnd === -1) {
    throw new Error('MIME headers not terminated');
  }

  const headers = mime
    .slice(headerStart, headerEnd)
    .replace(/\n[ \t]+/g, ' ');

  let body = mime.slice(headerEnd + 2);

  // Stop only at this text/plain part's actual MIME boundary
  const escapedBoundary = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const boundaryRegex = new RegExp(
    '(?:^|\\n)--' + escapedBoundary + '(?:--)?[ \\t]*(?:\\n|$)',
    'm'
  );

  const boundaryMatch = boundaryRegex.exec(body);

  if (boundaryMatch) {
    body = body.slice(0, boundaryMatch.index);
  }

  body = body.trim();

  const encodingMatch = headers.match(
    /Content-Transfer-Encoding:\s*([^\s]+)/i
  );

  const encoding = encodingMatch
    ? encodingMatch[1].toLowerCase()
    : '7bit';

  if (encoding === 'base64') {
    return Buffer.from(
      body.replace(/\s/g, ''),
      'base64'
    ).toString('utf8');
  }

  if (encoding === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }

  return body;
}

// Read the fixture subject
function extractSubject(raw) {
  const match = raw.match(/^SUBJECT:\s*(.+)$/mi);

  if (!match) {
    throw new Error('Subject not found');
  }

  return match[1].trim();
}

// Format dates using the local timezone
function formatDate(value) {
  if (!value) return null;

  const date = new Date(value);

  if (isNaN(date.getTime())) return null;

  const pad = n => String(n).padStart(2, '0');

  return (
    date.getFullYear() + '-' +
    pad(date.getMonth() + 1) + '-' +
    pad(date.getDate()) + ' ' +
    pad(date.getHours()) + ':' +
    pad(date.getMinutes())
  );
}

// Convert parser output into our expected schema
function normalize(result, type) {
  if (type === 'irctc') {
    return {
      pnr: result.pnr,
      from: result.fromStn,
      to: result.toStn,
      trainNo: result.trainNo,
      coach: result.coach,
      seat: result.seat,
      when: formatDate(result.eventDate)
    };
  }

  return {
    pnr: result.pnr,
    from: result.fromCity,
    to: result.toCity,
    seat: result.seat,
    when: formatDate(result.eventDate)
  };
}

// Evaluation statistics
const stats = {
  total: 0,
  passed: 0,
  failed: 0,
  errors: 0,
  byPath: {},
  byField: {}
};

console.log('\nBOOKING PARSER BASELINE RESULTS');
console.log('================================');

for (const [filename, exp] of Object.entries(expected)) {
  stats.total++;

  const filePath = path.join(FIXTURES, filename);

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const subject = extractSubject(raw);
    const body = extractPlainText(raw);
    
    const result = exp.type === 'irctc'
      ? context.parseIRCTCBody(subject, body)
      : context.parseKSRTCBody(body);

    const actual = normalize(result, exp.type);

    const comparableFields = Object.entries(exp).filter(
        ([key, value]) =>
            !['type', 'path'].includes(key) &&
        value !== undefined
    );

    let filePassed = comparableFields.length > 0;

    for (const [field, expectedValue] of comparableFields) {
      const actualValue = actual[field];

      const normalizeValue = value =>
        String(value).trim().replace(/\s*,\s*/g, ',');
      const passed = expectedValue === null
        ? actualValue === null
        : normalizeValue(actualValue ?? '') === normalizeValue(expectedValue);

      if (!stats.byField[field]) {
        stats.byField[field] = { passed: 0, total: 0 };
      }

      stats.byField[field].total++;

      if (passed) {
        stats.byField[field].passed++;
      } else {
        filePassed = false;

        console.log(
          `  MISMATCH ${filename} | ${field} | expected: ${expectedValue} | got: ${actualValue ?? 'null'}`
        );
      }
    }

    if (!stats.byPath[exp.path]) {
      stats.byPath[exp.path] = { passed: 0, total: 0 };
    }

    stats.byPath[exp.path].total++;

    if (filePassed) {
      stats.passed++;
      stats.byPath[exp.path].passed++;
      console.log(`PASS ${filename}`);
    } else {
      stats.failed++;
      console.log(`FAIL ${filename}`);
    }


  } catch (error) {
    stats.errors++;
    stats.failed++;

    console.log(`ERROR ${filename}: ${error.message}`);
  }
}

// Print summary
console.log('\n================================');
console.log('OVERALL RESULTS');
console.log('================================');

console.log(`Total fixtures: ${stats.total}`);
console.log(`Passed: ${stats.passed}`);
console.log(`Failed: ${stats.failed}`);
console.log(`Errors: ${stats.errors}`);

const evaluated = stats.total;

console.log(
  `Email-level accuracy: ${
    evaluated ? ((stats.passed / evaluated) * 100).toFixed(2) : 'N/A'
  }%`
);

console.log('\nACCURACY BY PATH');

for (const [pathName, data] of Object.entries(stats.byPath)) {
  console.log(
    `${pathName}: ${data.passed}/${data.total} (${((data.passed / data.total) * 100).toFixed(2)}%)`
  );
}

console.log('\nACCURACY BY FIELD');

for (const [field, data] of Object.entries(stats.byField)) {
  console.log(
    `${field}: ${data.passed}/${data.total} (${((data.passed / data.total) * 100).toFixed(2)}%)`
  );
}
