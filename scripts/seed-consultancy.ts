import 'dotenv/config';

import { fakerDE } from '@faker-js/faker';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool, type PoolClient } from 'pg';

import { getEnv } from '@/lib/config/env';

type IdRow = { id: string };
type Student = {
  code: string;
  firstName: string;
  lastName: string;
  nationality: string;
  targetCountry: string;
  packageCode: string;
  counsellorIndex: number;
};

const small = process.argv.includes('--small');
const counts = small
  ? { students: 10, applications: 15, counsellors: 3, visaCases: 4, faq: 8 }
  : { students: 40, applications: 60, counsellors: 6, visaCases: 15, faq: 12 };
const from = new Date('2026-01-01T09:00:00.000Z');
const to = new Date('2026-11-30T18:00:00.000Z');

function values<T extends Record<string, unknown>>(
  rows: T[],
  columns: number,
): { text: string; params: unknown[] } {
  const params = rows.flatMap((row) => Object.values(row));
  const placeholders = rows.map((_, row) => {
    const start = row * columns;
    return `(${Array.from({ length: columns }, (_, column) => `$${start + column + 1}`).join(', ')})`;
  });
  return { text: placeholders.join(', '), params };
}

function dateBetween(): Date {
  return fakerDE.date.between({ from, to });
}

async function insertRows<T extends Record<string, unknown>>(
  client: PoolClient,
  statement: string,
  rows: T[],
  columns: number,
) {
  const data = values(rows, columns);
  return client.query<IdRow>(`${statement} values ${data.text} returning id`, data.params);
}

function makeStudents(): Student[] {
  const students: Student[] = [
    {
      code: 'S-0007',
      firstName: 'Amira',
      lastName: 'Haddad',
      nationality: 'Jordanian',
      targetCountry: 'United Kingdom',
      packageCode: 'PLUS',
      counsellorIndex: 0,
    },
  ];
  for (let index = 0; students.length < counts.students; index += 1) {
    const codeNumber = index + 1 >= 7 ? index + 2 : index + 1;
    students.push({
      code: `S-${String(codeNumber).padStart(4, '0')}`,
      firstName: fakerDE.person.firstName(),
      lastName: fakerDE.person.lastName(),
      nationality: fakerDE.helpers.arrayElement([
        'German',
        'Indian',
        'Brazilian',
        'Turkish',
        'Nigerian',
        'Egyptian',
      ]),
      targetCountry: fakerDE.helpers.arrayElement([
        'Netherlands',
        'Canada',
        'Australia',
        'Ireland',
        'United Kingdom',
      ]),
      packageCode: fakerDE.helpers.arrayElement(['BASIC', 'PLUS', 'PREMIUM']),
      counsellorIndex: index % counts.counsellors,
    });
  }
  return students;
}

function makeApplications(students: Student[]): Array<Record<string, unknown>> {
  const amira = students.find((student) => student.code === 'S-0007');
  if (!amira) throw new Error('Could not create Amira Haddad fixture.');
  const applications: Array<Record<string, unknown>> = [
    {
      code: 'A-1042',
      studentCode: amira.code,
      university: 'University of Manchester',
      program: 'MSc Data Science',
      degree: 'master',
      country: 'United Kingdom',
      status: 'conditional_offer',
      submittedAt: new Date('2026-09-10T10:00:00Z'),
      decisionAt: new Date('2026-10-20T10:00:00Z'),
      notes: 'Conditional offer received; student is reviewing funding options.',
    },
    {
      code: 'A-1043',
      studentCode: amira.code,
      university: "King's College London",
      program: 'MSc AI',
      degree: 'master',
      country: 'United Kingdom',
      status: 'submitted',
      submittedAt: new Date('2026-10-15T10:00:00Z'),
      decisionAt: null,
      notes: 'Asked whether a scholarship is available.',
    },
  ];
  const universities = [
    ['University of Amsterdam', 'Netherlands', 'MSc Artificial Intelligence'],
    ['University of Toronto', 'Canada', 'Master of Management'],
    ['University of Melbourne', 'Australia', 'Bachelor of Commerce'],
    ['Trinity College Dublin', 'Ireland', 'MSc Computer Science'],
    ['University of Leeds', 'United Kingdom', 'BA International Relations'],
  ];
  for (let index = applications.length; index < counts.applications; index += 1) {
    const student = students[index % students.length];
    const [university, country, program] = universities[index % universities.length];
    const status = fakerDE.helpers.arrayElement([
      'draft',
      'submitted',
      'offer',
      'rejected',
      'enrolled',
    ]);
    const submittedAt = status === 'draft' ? null : dateBetween();
    const decisionAt = ['offer', 'rejected', 'enrolled'].includes(status)
      ? new Date(submittedAt!.getTime() + 14 * 86400000)
      : null;
    applications.push({
      code: `A-${String(1042 + index).padStart(4, '0')}`,
      studentCode: student.code,
      university,
      program,
      degree: program.startsWith('MSc') || program.startsWith('Master') ? 'master' : 'bachelor',
      country,
      status,
      submittedAt,
      decisionAt,
      notes:
        index % 5 === 0
          ? 'Asked whether a scholarship is available.'
          : 'Initial application review completed.',
    });
  }
  return applications;
}

async function seed() {
  let env;
  try {
    env = getEnv();
  } catch (error) {
    throw new Error(`Could not load seed configuration: ${(error as Error).message}`);
  }
  if (!env.DEMO_CONSULTANCY_SUPABASE_ADMIN_URL) {
    throw new Error(
      'DEMO_CONSULTANCY_SUPABASE_ADMIN_URL is required to seed Horizon Study Abroad. Add it to .env.',
    );
  }

  fakerDE.seed(7);
  const pool = new Pool({
    connectionString: env.DEMO_CONSULTANCY_SUPABASE_ADMIN_URL,
    ssl: { rejectUnauthorized: false },
  });
  const client = await pool.connect();
  try {
    const schema = await readFile(
      fileURLToPath(new URL('../supabase/consultancy/schema.sql', import.meta.url)),
      'utf8',
    );
    await client.query('begin');
    await client.query(schema);

    const packageRows = [
      {
        code: 'BASIC',
        name: 'Essential Guidance',
        price_eur: '990.00',
        includes: 'University shortlist and application checklist',
        sessions_included: 3,
      },
      {
        code: 'PLUS',
        name: 'Complete Application',
        price_eur: '1990.00',
        includes: 'Application strategy, document review and interview preparation',
        sessions_included: 6,
      },
      {
        code: 'PREMIUM',
        name: 'Full Journey',
        price_eur: '3490.00',
        includes: 'End-to-end applications, visa guidance and arrival planning',
        sessions_included: 12,
      },
    ];
    const packageResult = await insertRows(
      client,
      'insert into public.packages (code, name, price_eur, includes, sessions_included)',
      packageRows,
      5,
    );
    const packageIds = new Map(
      packageRows.map((row, index) => [row.code, packageResult.rows[index].id]),
    );

    const counsellorRows = Array.from({ length: counts.counsellors }, (_, index) => ({
      name: index === 0 ? 'Sophie Weber' : fakerDE.person.fullName(),
      email: `counsellor${index + 1}@horizon-study.example`,
      speciality: ['uk', 'europe', 'canada', 'australia'][index % 4],
      active: index !== counts.counsellors - 1,
    }));
    const counsellorResult = await insertRows(
      client,
      'insert into public.counsellors (name, email, speciality, active)',
      counsellorRows,
      4,
    );
    const counsellorIds = counsellorResult.rows.map((row) => row.id);

    const students = makeStudents();
    const studentRows = students.map((student, index) => ({
      student_code: student.code,
      first_name: student.firstName,
      last_name: student.lastName,
      email: `${student.firstName}.${student.lastName}.${index}@example.de`.toLowerCase(),
      phone: fakerDE.phone.number(),
      nationality: student.nationality,
      date_of_birth: fakerDE.date.birthdate({ min: 18, max: 35, mode: 'age' }),
      passport_number: `P${String(7000000 + index).padStart(7, '0')}`,
      target_country: student.targetCountry,
      intake: fakerDE.helpers.arrayElement(['2027-01', '2027-09', '2028-01']),
      package_id: packageIds.get(student.packageCode),
      counsellor_id: counsellorIds[student.counsellorIndex],
      created_at: dateBetween(),
    }));
    const studentResult = await insertRows(
      client,
      'insert into public.students (student_code, first_name, last_name, email, phone, nationality, date_of_birth, passport_number, target_country, intake, package_id, counsellor_id, created_at)',
      studentRows,
      13,
    );
    const studentIds = new Map(
      students.map((student, index) => [student.code, studentResult.rows[index].id]),
    );

    const applications = makeApplications(students);
    const applicationRows = applications.map((application) => ({
      application_code: application.code,
      student_id: studentIds.get(application.studentCode as string),
      university: application.university,
      program: application.program,
      degree: application.degree,
      country: application.country,
      status: application.status,
      submitted_at: application.submittedAt,
      decision_at: application.decisionAt,
      notes: application.notes,
    }));
    await insertRows(
      client,
      'insert into public.applications (application_code, student_id, university, program, degree, country, status, submitted_at, decision_at, notes)',
      applicationRows,
      10,
    );

    const kinds = [
      'transcript',
      'passport_copy',
      'language_certificate',
      'motivation_letter',
      'reference_letter',
    ];
    const documentRows = students.flatMap((student, studentIndex) => {
      const selectedKinds =
        student.code === 'S-0007'
          ? ['transcript', 'passport_copy', 'language_certificate']
          : fakerDE.helpers.arrayElements(kinds, fakerDE.number.int({ min: 3, max: 5 }));
      return selectedKinds.map((kind, kindIndex) => ({
        student_id: studentIds.get(student.code),
        kind,
        status:
          student.code === 'S-0007'
            ? ['verified', 'received', 'missing'][kindIndex]
            : studentIndex > 0 && studentIndex < 3 && kindIndex === 0
              ? 'rejected'
              : fakerDE.helpers.arrayElement(['missing', 'received', 'verified']),
        updated_at: dateBetween(),
      }));
    });
    await insertRows(
      client,
      'insert into public.documents (student_id, kind, status, updated_at)',
      documentRows,
      4,
    );

    const visaStudents = students.slice(0, counts.visaCases);
    const visaRows = visaStudents.map((student, index) => ({
      student_id: studentIds.get(student.code),
      country: student.targetCountry,
      status:
        student.code === 'S-0007'
          ? 'not_started'
          : fakerDE.helpers.arrayElement(['preparing', 'submitted', 'approved']),
      appointment_at: index % 3 === 0 ? new Date('2027-02-15T10:00:00Z') : null,
      updated_at: dateBetween(),
    }));
    await insertRows(
      client,
      'insert into public.visa_cases (student_id, country, status, appointment_at, updated_at)',
      visaRows,
      5,
    );

    const faqTopics = ['applications', 'visa', 'costs', 'documents'];
    const faqRows = Array.from({ length: counts.faq }, (_, index) => ({
      question: [
        'How do I choose a university?',
        'Do I need a blocked account?',
        'What are the consultancy fees?',
        'Which documents need translation?',
      ][index % 4],
      answer: [
        'We compare course fit, entry requirements and career goals.',
        'Requirements depend on the destination and visa route.',
        'Your package price includes the listed sessions and support.',
        'We confirm translation requirements for each university.',
      ][index % 4],
      topic: faqTopics[index % faqTopics.length],
      updated_at: dateBetween(),
    }));
    await insertRows(
      client,
      'insert into public.faq (question, answer, topic, updated_at)',
      faqRows,
      4,
    );

    await client.query('commit');
    console.log(
      `Seeded Horizon Study Abroad (${small ? 'small' : 'default'}): ${students.length} students, ${applications.length} applications, ${packageRows.length} packages, ${counsellorRows.length} counsellors, ${documentRows.length} documents, ${visaRows.length} visa cases, ${faqRows.length} FAQ rows.`,
    );
    console.log('Next: create the read-only access for the consultancy Supabase project.');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

void seed().catch((error: unknown) => {
  console.error(`Horizon Study Abroad seed failed: ${(error as Error).message}`);
  process.exitCode = 1;
});
