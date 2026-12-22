import type {
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamQuestionCluster,
  ExamQuestionsResult,
  ExamSprintSetup,
  LineLensExplanation,
  QuizData,
} from '../types/study';
import type { ExamStudyPlan } from '../lib/examPlan';
import { addDays, toIsoDate } from '../lib/examPlan';

export interface SampleExamBundle {
  setup: ExamSprintSetup;
  result: ExamQuestionsResult;
  answers: Record<string, ExamAnswerData>;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  plan: ExamStudyPlan;
}

const SAMPLE_NOTES = `Unit 1: Cybersecurity Fundamentals & CIA Triad
Confidentiality ensures that sensitive information is accessible only to authorized individuals, systems, or processes. Common controls include encryption (AES, RSA), access control lists (ACLs), and multi-factor authentication (MFA).

Integrity ensures that data remains accurate, complete, and unaltered during storage or transit. Hashing algorithms (SHA-256), digital signatures, and checksums detect unauthorized modifications.

Availability guarantees that information and computing resources are reliably accessible to authorized users whenever needed. Redundancy, load balancing, backups, and DDoS mitigation protect availability.

Unit 2: Network Security & Cryptography
Symmetric encryption uses a single shared secret key for both encryption and decryption, making it fast for bulk data (e.g., AES). Asymmetric encryption uses a public/private key pair (e.g., RSA), enabling secure key exchange and digital signatures.

Firewalls filter incoming and outgoing network traffic based on predefined security rules. Intrusion Detection Systems (IDS) monitor traffic for suspicious activity and alert administrators, while Intrusion Prevention Systems (IPS) actively block threats.

Unit 3: Authentication & Web Security
Multi-factor authentication (MFA) combines two or more independent factors: something you know (password), something you have (hardware token/OTP), and something you are (biometrics).

SQL injection occurs when untrusted user input is concatenated directly into database queries. Prepared statements (parameterized queries) and input validation prevent it. Cross-Site Scripting (XSS) injects malicious scripts into web pages viewed by other users and is mitigated by output encoding and Content Security Policy (CSP).`;

const SAMPLE_SYLLABUS = `Unit 1: Introduction to Cybersecurity, CIA Triad, Threats & Controls
Unit 2: Cryptography, Symmetric vs Asymmetric Encryption, Firewalls, IDS/IPS
Unit 3: Authentication (MFA), Web Vulnerabilities (SQL Injection, XSS)`;

const SAMPLE_QUESTION_BANK = `Q1. Explain the CIA Triad in detail with suitable examples and controls. (10 marks)
Q2. Differentiate between Symmetric and Asymmetric encryption. (5 marks)
Q3. Explain the role of Firewalls, IDS, and IPS in network security. (10 marks)
Q4. What is Multi-Factor Authentication (MFA)? Explain its factors. (5 marks)
Q5. Explain SQL Injection and Cross-Site Scripting (XSS) along with prevention techniques. (10 marks)`;

const LINE_LENS_FALLBACKS: Array<{
  pattern: RegExp;
  explanation: Omit<LineLensExplanation, 'originalSentence'>;
}> = [
  {
    pattern: /confidentiality/i,
    explanation: {
      simpleExplanation:
        'Confidentiality means keeping private data secret so only approved people or systems can read it.',
      analogy:
        'Like locking your diary with a key that only you have — anyone else sees a closed lock.',
      technicalTerms: [
        {
          term: 'Encryption',
          meaning: 'Scrambling readable data into ciphertext that needs a key to unlock.',
        },
        {
          term: 'ACL',
          meaning: 'Access Control List — a table defining who is allowed to access a resource.',
        },
      ],
      whyItMatters:
        'Without confidentiality, passwords, medical records, and financial data can be leaked.',
      exampleQuestion: 'Define confidentiality and name two controls that enforce it.',
      topic: 'Unit 1: CIA Triad',
      language: 'en',
    },
  },
  {
    pattern: /integrity/i,
    explanation: {
      simpleExplanation:
        'Integrity means making sure data has not been tampered with, corrupted, or secretly changed.',
      analogy:
        'Like a tamper-evident wax seal on an envelope — if the seal is broken, you know someone opened it.',
      technicalTerms: [
        {
          term: 'SHA-256',
          meaning: 'A cryptographic hash function that produces a unique fingerprint for data.',
        },
        {
          term: 'Digital signature',
          meaning: 'A cryptographic proof verifying both the sender and that the message was unchanged.',
        },
      ],
      whyItMatters:
        'Altered bank transactions or software updates can cause severe security and financial harm.',
      exampleQuestion: 'How do hashing and digital signatures help preserve data integrity?',
      topic: 'Unit 1: CIA Triad',
      language: 'en',
    },
  },
  {
    pattern: /availability/i,
    explanation: {
      simpleExplanation:
        'Availability means systems and data stay up and reachable whenever authorized users need them.',
      analogy:
        'Like a 24/7 ATM that always has cash and power when you walk up to withdraw money.',
      technicalTerms: [
        {
          term: 'Redundancy',
          meaning: 'Keeping backup servers or paths ready to take over if a primary component fails.',
        },
        {
          term: 'DDoS mitigation',
          meaning: 'Filtering overwhelming fake traffic so legitimate users can still reach a service.',
        },
      ],
      whyItMatters:
        'Even perfectly encrypted data is useless if an outage or attack blocks users from accessing it.',
      exampleQuestion: 'List three measures used to maintain high availability.',
      topic: 'Unit 1: CIA Triad',
      language: 'en',
    },
  },
  {
    pattern: /symmetric|asymmetric|encryption|rsa|aes/i,
    explanation: {
      simpleExplanation:
        'Encryption hides data using mathematical keys; symmetric uses one shared key, while asymmetric uses a matched public/private key pair.',
      analogy:
        'Symmetric is one house key shared with a roommate; asymmetric is a public mailbox anyone can drop mail into, unlocked only by your private key.',
      technicalTerms: [
        {
          term: 'AES',
          meaning: 'Advanced Encryption Standard, a fast symmetric cipher for bulk data.',
        },
        {
          term: 'RSA',
          meaning: 'A widely used asymmetric algorithm for secure key exchange and digital signatures.',
        },
      ],
      whyItMatters:
        'Modern protocols like HTTPS combine both to get secure key exchange and fast encrypted traffic.',
      exampleQuestion: 'Compare symmetric and asymmetric encryption in terms of keys and speed.',
      topic: 'Unit 2: Network Security & Cryptography',
      language: 'en',
    },
  },
];

export function getCachedLineLensFallback(
  sentence: string,
): LineLensExplanation | null {
  const trimmed = sentence.trim();
  if (!trimmed) return null;
  const match = LINE_LENS_FALLBACKS.find((entry) => entry.pattern.test(trimmed));
  if (!match) return null;
  return {
    originalSentence: trimmed,
    ...match.explanation,
  };
}

export function createSampleUnitQuiz(unit: string): QuizData {
  const now = new Date().toISOString();
  const topic = unit.trim() || 'Cybersecurity Fundamentals';

  return {
    title: `${topic} — Offline Practice Quiz`,
    topic,
    difficulty: 'medium',
    language: 'en',
    generatedAt: now,
    questions: [
      {
        id: 'sample-q1',
        question: 'Which pillar of the CIA triad prevents unauthorized disclosure of sensitive data?',
        options: ['Confidentiality', 'Integrity', 'Availability', 'Non-repudiation'],
        correctIndex: 0,
        explanation:
          'Confidentiality ensures that only authorized users or systems can access sensitive information, often enforced with encryption and access controls.',
        sourceQuote:
          'Confidentiality ensures that sensitive information is accessible only to authorized individuals, systems, or processes.',
        topic,
        difficulty: 'easy',
      },
      {
        id: 'sample-q2',
        question: 'Which mechanism is primarily used to detect unauthorized modification of stored data?',
        options: ['Load balancing', 'Hashing (e.g., SHA-256)', 'DDoS mitigation', 'Port forwarding'],
        correctIndex: 1,
        explanation:
          'Cryptographic hashes like SHA-256 change completely if even a single bit of data is altered, making tampering detectable.',
        sourceQuote:
          'Hashing algorithms (SHA-256), digital signatures, and checksums detect unauthorized modifications.',
        topic,
        difficulty: 'medium',
      },
      {
        id: 'sample-q3',
        question: 'What is the main advantage of symmetric encryption over asymmetric encryption?',
        options: [
          'It eliminates key distribution challenges',
          'It uses two separate keys per user',
          'It is much faster for encrypting large volumes of data',
          'It automatically provides digital signatures',
        ],
        correctIndex: 2,
        explanation:
          'Symmetric algorithms like AES are computationally much faster than asymmetric algorithms like RSA, making them ideal for bulk data encryption.',
        sourceQuote:
          'Symmetric encryption uses a single shared secret key for both encryption and decryption, making it fast for bulk data (e.g., AES).',
        topic,
        difficulty: 'medium',
      },
      {
        id: 'sample-q4',
        question: 'How does an IPS differ from an IDS?',
        options: [
          'An IPS only logs traffic, while an IDS blocks it',
          'An IPS actively blocks detected threats, while an IDS monitors and alerts',
          'An IDS replaces a firewall completely',
          'An IPS works only for physical security',
        ],
        correctIndex: 1,
        explanation:
          'An Intrusion Detection System (IDS) is passive and alerts administrators, whereas an Intrusion Prevention System (IPS) sits inline and blocks malicious traffic.',
        sourceQuote:
          'Intrusion Detection Systems (IDS) monitor traffic for suspicious activity and alert administrators, while Intrusion Prevention Systems (IPS) actively block threats.',
        topic,
        difficulty: 'medium',
      },
      {
        id: 'sample-q5',
        question: 'Which coding practice directly prevents SQL injection?',
        options: [
          'Using stronger CSS styling',
          'Storing passwords in plain text',
          'Using prepared statements (parameterized queries)',
          'Disabling HTTPS',
        ],
        correctIndex: 2,
        explanation:
          'Parameterized queries separate SQL code from user-supplied data so input cannot alter query logic.',
        sourceQuote:
          'Prepared statements (parameterized queries) and input validation prevent it.',
        topic,
        difficulty: 'easy',
      },
    ],
  };
}

export function createSampleExamBundle(): SampleExamBundle {
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const examDate = toIsoDate(addDays(nowDate, 5));

  const setup: ExamSprintSetup = {
    subjectName: 'Cybersecurity Fundamentals (Sample)',
    examDate,
    totalMarks: 80,
    notes: SAMPLE_NOTES,
    notesFileName: 'sample-cybersecurity-notes.txt',
    syllabus: SAMPLE_SYLLABUS,
    syllabusFileName: 'sample-syllabus.txt',
    questionBank: SAMPLE_QUESTION_BANK,
    questionBankFileName: 'sample-question-bank.txt',
    pastPapers: [
      {
        id: 'pp-2024',
        year: '2024',
        fileName: 'paper-2024.txt',
        text: '1. Explain the CIA Triad with examples. (10)\n2. Compare Symmetric vs Asymmetric encryption. (5)\n3. Explain SQL Injection and XSS prevention. (10)',
      },
    ],
    paperPatternMode: 'auto',
    paperPatternPreset: 'mu_80',
  };

  const clusters: ExamQuestionCluster[] = [
    {
      id: 'ec-1',
      question: 'Explain the CIA Triad in detail with suitable examples and security controls.',
      unit: 'Unit 1: CIA Triad',
      marks: 10,
      totalMarks: 20,
      yearsAppeared: ['2024'],
      yearsCount: 1,
      occurrences: 2,
      inSyllabus: true,
      priorityScore: 95,
      tag: 'must',
      evidenceLine: 'Asked in 2024 paper & Question Bank (10 marks).',
      members: [
        {
          text: 'Explain the CIA Triad in detail with suitable examples and controls.',
          marks: 10,
          year: null,
          source: 'question_bank',
          unit: 'Unit 1: CIA Triad',
        },
        {
          text: 'Explain the CIA Triad with examples.',
          marks: 10,
          year: '2024',
          source: 'past_paper',
          unit: 'Unit 1: CIA Triad',
        },
      ],
    },
    {
      id: 'ec-2',
      question: 'Differentiate between Symmetric and Asymmetric encryption.',
      unit: 'Unit 2: Network Security & Cryptography',
      marks: 5,
      totalMarks: 10,
      yearsAppeared: ['2024'],
      yearsCount: 1,
      occurrences: 2,
      inSyllabus: true,
      priorityScore: 84,
      tag: 'must',
      evidenceLine: 'Asked in 2024 paper & Question Bank (5 marks).',
      members: [
        {
          text: 'Differentiate between Symmetric and Asymmetric encryption.',
          marks: 5,
          year: null,
          source: 'question_bank',
          unit: 'Unit 2: Network Security & Cryptography',
        },
      ],
    },
    {
      id: 'ec-3',
      question: 'Explain the role of Firewalls, IDS, and IPS in network security.',
      unit: 'Unit 2: Network Security & Cryptography',
      marks: 10,
      totalMarks: 10,
      yearsAppeared: [],
      yearsCount: 0,
      occurrences: 1,
      inSyllabus: true,
      priorityScore: 76,
      tag: 'should',
      evidenceLine: 'Listed in Question Bank (10 marks).',
      members: [
        {
          text: 'Explain the role of Firewalls, IDS, and IPS in network security.',
          marks: 10,
          year: null,
          source: 'question_bank',
          unit: 'Unit 2: Network Security & Cryptography',
        },
      ],
    },
    {
      id: 'ec-4',
      question: 'What is Multi-Factor Authentication (MFA)? Explain its three factors.',
      unit: 'Unit 3: Authentication & Web Security',
      marks: 5,
      totalMarks: 5,
      yearsAppeared: [],
      yearsCount: 0,
      occurrences: 1,
      inSyllabus: true,
      priorityScore: 68,
      tag: 'if_time',
      evidenceLine: 'Listed in Question Bank (5 marks).',
      members: [
        {
          text: 'What is Multi-Factor Authentication (MFA)? Explain its factors.',
          marks: 5,
          year: null,
          source: 'question_bank',
          unit: 'Unit 3: Authentication & Web Security',
        },
      ],
    },
    {
      id: 'ec-5',
      question: 'Explain SQL Injection and Cross-Site Scripting (XSS) along with prevention techniques.',
      unit: 'Unit 3: Authentication & Web Security',
      marks: 10,
      totalMarks: 20,
      yearsAppeared: ['2024'],
      yearsCount: 1,
      occurrences: 2,
      inSyllabus: true,
      priorityScore: 90,
      tag: 'must',
      evidenceLine: 'Asked in 2024 paper & Question Bank (10 marks).',
      members: [
        {
          text: 'Explain SQL Injection and Cross-Site Scripting (XSS) along with prevention techniques.',
          marks: 10,
          year: '2024',
          source: 'past_paper',
          unit: 'Unit 3: Authentication & Web Security',
        },
      ],
    },
  ];

  const result: ExamQuestionsResult = {
    subjectName: setup.subjectName,
    examDate,
    paperTotalMarks: 80,
    usedPastPapers: true,
    hasQuestionBank: true,
    hasSyllabus: true,
    rankingNote:
      'Ranked from the sample 2024 past paper, question bank, and syllabus.',
    totalExtracted: 8,
    units: [
      'Unit 1: CIA Triad',
      'Unit 2: Network Security & Cryptography',
      'Unit 3: Authentication & Web Security',
    ],
    clusters,
    language: 'en',
    generatedAt: now,
  };

  const answers: Record<string, ExamAnswerData> = {
    'ec-1': {
      questionId: 'ec-1',
      question: clusters[0].question,
      marks: 10,
      coverage: 'full',
      missingParts: [],
      formatType: 'long_essay',
      intro:
        'The CIA Triad — Confidentiality, Integrity, and Availability — is the core model used to design and evaluate information security controls.',
      sections: [
        {
          heading: 'Confidentiality',
          content:
            'Confidentiality ensures that sensitive information is accessible only to authorized individuals, systems, or processes.',
          points: [
            'Protected using encryption (AES, RSA).',
            'Enforced with access control lists (ACLs) and multi-factor authentication (MFA).',
          ],
          sourceQuote:
            'Confidentiality ensures that sensitive information is accessible only to authorized individuals, systems, or processes.',
        },
        {
          heading: 'Integrity',
          content:
            'Integrity ensures that data remains accurate, complete, and unaltered during storage or transit.',
          points: [
            'Hashing algorithms such as SHA-256 detect tampering.',
            'Digital signatures and checksums validate authenticity and completeness.',
          ],
          sourceQuote:
            'Integrity ensures that data remains accurate, complete, and unaltered during storage or transit.',
        },
        {
          heading: 'Availability',
          content:
            'Availability guarantees that information and computing resources are reliably accessible to authorized users whenever needed.',
          points: [
            'Maintained through redundancy, load balancing, and regular backups.',
            'Protected against outages via DDoS mitigation.',
          ],
          sourceQuote:
            'Availability guarantees that information and computing resources are reliably accessible to authorized users whenever needed.',
        },
      ],
      diagramText:
        '      [ Confidentiality ]\n            /     \\\n           /  CIA  \\\n          /  Triad  \\\n  [ Integrity ]---[ Availability ]',
      table: {
        caption: 'CIA Triad Summary',
        headers: ['Pillar', 'Goal', 'Common Controls'],
        rows: [
          ['Confidentiality', 'Prevent unauthorized reading', 'AES, RSA, ACLs, MFA'],
          ['Integrity', 'Prevent unauthorized modification', 'SHA-256, digital signatures, checksums'],
          ['Availability', 'Ensure reliable access', 'Redundancy, backups, load balancing, DDoS mitigation'],
        ],
      },
      example:
        'Online banking uses TLS encryption (Confidentiality), transaction hashes (Integrity), and redundant servers (Availability).',
      conclusion:
        'A balanced security posture protects all three pillars together, since a failure in any one pillar compromises the system.',
      sourceQuote:
        'Confidentiality ensures that sensitive information is accessible only to authorized individuals, systems, or processes.',
      language: 'en',
      generatedAt: now,
    },
    'ec-2': {
      questionId: 'ec-2',
      question: clusters[1].question,
      marks: 5,
      coverage: 'full',
      missingParts: [],
      formatType: 'medium_structured',
      intro:
        'Both symmetric and asymmetric encryption protect data confidentiality, but they differ in how keys are structured and used.',
      sections: [
        {
          heading: 'Key Differences',
          content:
            'Symmetric encryption uses a single shared secret key for both encryption and decryption, whereas asymmetric encryption uses a public/private key pair.',
          points: [
            'Symmetric (e.g., AES) is fast and ideal for bulk data.',
            'Asymmetric (e.g., RSA) enables secure key exchange and digital signatures.',
          ],
          sourceQuote:
            'Symmetric encryption uses a single shared secret key for both encryption and decryption, making it fast for bulk data (e.g., AES).',
        },
      ],
      diagramText: null,
      table: {
        caption: 'Symmetric vs Asymmetric Encryption',
        headers: ['Aspect', 'Symmetric', 'Asymmetric'],
        rows: [
          ['Keys', 'Single shared secret key', 'Public & private key pair'],
          ['Speed', 'Fast (bulk data)', 'Slower (key exchange/signatures)'],
          ['Example', 'AES', 'RSA'],
        ],
      },
      example: 'HTTPS uses RSA/ECDH to exchange a session key and AES to encrypt page traffic.',
      conclusion:
        'Real-world systems combine both approaches to balance speed and secure key exchange.',
      sourceQuote:
        'Asymmetric encryption uses a public/private key pair (e.g., RSA), enabling secure key exchange and digital signatures.',
      language: 'en',
      generatedAt: now,
    },
  };

  const confidenceMap: Record<string, ExamAnswerConfidence> = {
    'ec-1': 'know',
    'ec-2': 'shaky',
  };

  const plan: ExamStudyPlan = {
    daysLeft: 5,
    hasExamDate: true,
    triageMode: false,
    replanned: false,
    dailyMarkTarget: 10,
    days: [
      {
        dayNumber: 1,
        date: toIsoDate(nowDate),
        isRevisionDay: false,
        questions: [clusters[0]],
        totalMarks: 10,
        estimatedMinutes: 45,
      },
      {
        dayNumber: 2,
        date: toIsoDate(addDays(nowDate, 1)),
        isRevisionDay: false,
        questions: [clusters[4]],
        totalMarks: 10,
        estimatedMinutes: 45,
      },
      {
        dayNumber: 3,
        date: toIsoDate(addDays(nowDate, 2)),
        isRevisionDay: false,
        questions: [clusters[1], clusters[3]],
        totalMarks: 10,
        estimatedMinutes: 40,
      },
      {
        dayNumber: 4,
        date: toIsoDate(addDays(nowDate, 3)),
        isRevisionDay: false,
        questions: [clusters[2]],
        totalMarks: 10,
        estimatedMinutes: 40,
      },
      {
        dayNumber: 5,
        date: toIsoDate(addDays(nowDate, 4)),
        isRevisionDay: true,
        questions: [clusters[0], clusters[1], clusters[4]],
        totalMarks: 25,
        estimatedMinutes: 60,
      },
    ],
    totalScheduledQuestions: 5,
    totalScheduledMarks: 40,
    generatedAt: now,
  };

  return {
    setup,
    result,
    answers,
    confidenceMap,
    plan,
  };
}
