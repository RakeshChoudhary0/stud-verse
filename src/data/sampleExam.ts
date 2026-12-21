import type {
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamQuestionsResult,
  ExamSprintSetup,
  LineLensExplanation,
  QuizData,
} from '../types/study';
import { addDays, buildExamStudyPlan, toIsoDate, type ExamStudyPlan } from '../lib/examPlan';
import { sentenceHash } from '../lib/text';

export const SAMPLE_EXAM_NOTES = `Unit 1: Core Security Principles
Cybersecurity is the practice of protecting computers, networks, servers, mobile devices, and electronic data from unauthorized access, damage, or digital attacks. Effective cybersecurity combines technical controls, secure processes, and informed human behavior.

The foundation of information security rests on three core principles known as the CIA Triad.
Confidentiality ensures that sensitive information is accessible only to authorized individuals or systems. Tools such as encryption, strong passwords, and strict access permissions protect confidentiality so outsiders cannot read private messages or financial records.
Integrity ensures that data remains accurate, complete, and unaltered during storage or transmission. Cryptographic hash functions (like SHA-256) and digital signatures help detect if a file or transaction has been tampered with by an attacker.
Availability ensures that systems, networks, and data remain reliable and accessible to authorized users whenever needed. Organizations maintain availability using regular backups, redundant servers, failover clusters, hardware maintenance, and protection against Distributed Denial of Service (DDoS) attacks.

Unit 2: Threats & Social Engineering
Phishing is a social engineering attack in which attackers disguise themselves as trusted institutions—such as a bank, university, or email provider—to trick users into revealing passwords, credit card numbers, or one-time codes. Phishing messages often create a false sense of urgency, include look-alike web addresses, or contain malicious attachments. Verifying the sender address, hovering over links before clicking, and never sharing passwords through email are practical defenses against phishing.
Ransomware is malicious software that encrypts a victim's files and demands payment for the decryption key. Regular offline backups and timely software patching are the primary defenses against ransomware.
A Distributed Denial of Service (DDoS) attack floods a server or network with overwhelming traffic from many compromised machines (a botnet), exhausting bandwidth or compute resources so legitimate users cannot reach the service.

Unit 3: Authentication & Access Control
Authentication verifies that a user or device really is who it claims to be before granting access. It relies on three main factors: something you know (password or PIN), something you have (smartphone authenticator app or hardware security key), and something you are (biometrics such as a fingerprint or face scan).
Multi-factor authentication (MFA) combines at least two independent factors, drastically reducing the risk of account takeover even if a password is leaked.
Authorization happens after authentication and determines what specific actions and resources the verified user is permitted to access. The Principle of Least Privilege states that every user and process should receive only the minimum permissions necessary to perform its task. Role-Based Access Control (RBAC) assigns permissions to roles (such as student, faculty, admin) rather than individual accounts.

Unit 4: Cryptography & Network Defense
Encryption transforms readable plaintext into unreadable ciphertext using a mathematical algorithm and a secret key. Only someone with the correct decryption key can recover the plaintext.
Symmetric encryption uses a single shared key for both encryption and decryption (for example, AES). It is fast and ideal for large files, but requires a secure channel to share the secret key.
Asymmetric encryption uses a mathematically linked key pair: a public key anyone can use to encrypt data and a private key kept secret by the owner to decrypt it (for example, RSA). It solves key distribution but is slower than symmetric encryption.
A Firewall monitors and filters incoming and outgoing network traffic based on predefined security rules, acting as a barrier between trusted internal networks and untrusted external networks such as the internet. Modern secure websites rely on HTTPS (HTTP over TLS), which combines asymmetric encryption for safe key exchange with symmetric encryption for fast ongoing protection.`;

export const SAMPLE_EXAM_SYLLABUS = `Unit 1: Core Security Principles
- Definition and scope of cybersecurity
- CIA Triad: Confidentiality, Integrity, and Availability
- Security mechanisms: hashing, digital signatures, backups, redundancy

Unit 2: Threats & Social Engineering
- Phishing attacks, warning signs, and defenses
- Ransomware lifecycle and mitigation
- Distributed Denial of Service (DDoS) attacks and botnets

Unit 3: Authentication & Access Control
- Three authentication factors and Multi-Factor Authentication (MFA)
- Authentication vs Authorization
- Principle of Least Privilege and Role-Based Access Control (RBAC)

Unit 4: Cryptography & Network Defense
- Plaintext, ciphertext, symmetric encryption (AES) vs asymmetric encryption (RSA)
- Firewalls and traffic filtering
- HTTPS / TLS secure communication`;

export const SAMPLE_EXAM_QUESTION_BANK = `Q1. Define the CIA Triad and explain its three pillars with examples. (10 marks) [Unit 1]
Q2. What is phishing? List practical ways to identify and defend against phishing attacks. (5 marks) [Unit 2]
Q3. Differentiate between authentication and authorization. (2 marks) [Unit 3]
Q4. Explain symmetric and asymmetric encryption with examples and comparison. (10 marks) [Unit 4]
Q5. What is Multi-Factor Authentication (MFA)? Explain its three factors. (5 marks) [Unit 3]
Q6. Explain DDoS attacks and how organizations maintain system availability. (5 marks) [Unit 2]
Q7. What is a firewall and how does it protect a network? (5 marks) [Unit 4]
Q8. Define the Principle of Least Privilege. (2 marks) [Unit 3]
Q9. Explain ransomware and the primary steps to defend against it. (5 marks) [Unit 2]`;

export const SAMPLE_PAST_PAPERS = [
  {
    id: 'sample-pp-2022',
    year: '2022',
    fileName: 'Cybersecurity_Paper_2022.pdf',
    text: `1. Explain Confidentiality, Integrity, and Availability (CIA Triad) with suitable security mechanisms. (10 marks)
2. Compare symmetric encryption and asymmetric encryption. (10 marks)
3. What is phishing? Give four preventive measures. (5 marks)
4. Define authentication and authorization. (2 marks)`,
  },
  {
    id: 'sample-pp-2023',
    year: '2023',
    fileName: 'Cybersecurity_Paper_2023.pdf',
    text: `1. Discuss the three pillars of the CIA Triad and why each matters in online systems. (10 marks)
2. Explain Multi-Factor Authentication (MFA) and describe the three authentication factors. (5 marks)
3. Differentiate between symmetric (AES) and asymmetric (RSA) encryption. (8 marks)
4. Explain Distributed Denial of Service (DDoS) attacks and backup strategies. (5 marks)
5. What is the Principle of Least Privilege? (2 marks)`,
  },
  {
    id: 'sample-pp-2024',
    year: '2024',
    fileName: 'Cybersecurity_Paper_2024.pdf',
    text: `1. Explain the CIA Triad with mechanisms used to maintain each principle. (10 marks)
2. Explain phishing attacks as a social engineering threat and list defenses. (5 marks)
3. Explain the role of a firewall and how HTTPS uses both asymmetric and symmetric encryption. (8 marks)
4. Explain ransomware attacks and practical mitigation measures. (5 marks)
5. What is Role-Based Access Control (RBAC)? (2 marks)`,
  },
];

export interface SampleExamBundle {
  setup: ExamSprintSetup;
  result: ExamQuestionsResult;
  answers: Record<string, ExamAnswerData>;
  confidenceMap: Record<string, ExamAnswerConfidence>;
  plan: ExamStudyPlan;
}

export function createSampleExamBundle(): SampleExamBundle {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const examDate = toIsoDate(addDays(today, 5));

  const setup: ExamSprintSetup = {
    subjectName: 'Cybersecurity Fundamentals',
    examDate,
    totalMarks: 100,
    notes: SAMPLE_EXAM_NOTES,
    notesFileName: 'Cybersecurity_Notes.docx',
    syllabus: SAMPLE_EXAM_SYLLABUS,
    syllabusFileName: 'CS_Syllabus.pdf',
    questionBank: SAMPLE_EXAM_QUESTION_BANK,
    questionBankFileName: 'College_Question_Bank.pdf',
    pastPapers: SAMPLE_PAST_PAPERS,
  };

  const now = new Date().toISOString();

  const result: ExamQuestionsResult = {
    subjectName: setup.subjectName,
    examDate,
    paperTotalMarks: 100,
    usedPastPapers: true,
    hasQuestionBank: true,
    hasSyllabus: true,
    rankingNote:
      'Ranked by repeated appearances across past papers, total marks, and syllabus alignment.',
    totalExtracted: 18,
    units: [
      'Unit 1: Core Security Principles',
      'Unit 2: Threats & Social Engineering',
      'Unit 3: Authentication & Access Control',
      'Unit 4: Cryptography & Network Defense',
    ],
    language: 'en',
    generatedAt: now,
    clusters: [
      {
        id: 'ec-1',
        question:
          'Explain the CIA Triad (Confidentiality, Integrity, and Availability) with security mechanisms and examples.',
        unit: 'Unit 1: Core Security Principles',
        marks: 10,
        totalMarks: 40,
        yearsAppeared: ['2022', '2023', '2024'],
        yearsCount: 3,
        occurrences: 4,
        inSyllabus: true,
        priorityScore: 19,
        tag: 'must',
        evidenceLine: 'Asked in 2022, 2023, 2024 - 10 marks',
        members: [
          {
            text: 'Define the CIA Triad and explain its three pillars with examples.',
            marks: 10,
            year: null,
            source: 'question_bank',
            unit: 'Unit 1: Core Security Principles',
          },
          {
            text: 'Explain Confidentiality, Integrity, and Availability (CIA Triad) with suitable security mechanisms.',
            marks: 10,
            year: '2022',
            source: 'past_paper',
            unit: 'Unit 1: Core Security Principles',
          },
          {
            text: 'Discuss the three pillars of the CIA Triad and why each matters in online systems.',
            marks: 10,
            year: '2023',
            source: 'past_paper',
            unit: 'Unit 1: Core Security Principles',
          },
          {
            text: 'Explain the CIA Triad with mechanisms used to maintain each principle.',
            marks: 10,
            year: '2024',
            source: 'past_paper',
            unit: 'Unit 1: Core Security Principles',
          },
        ],
      },
      {
        id: 'ec-2',
        question:
          'Compare symmetric encryption (AES) and asymmetric encryption (RSA) with examples and use cases.',
        unit: 'Unit 4: Cryptography & Network Defense',
        marks: 10,
        totalMarks: 28,
        yearsAppeared: ['2022', '2023'],
        yearsCount: 2,
        occurrences: 3,
        inSyllabus: true,
        priorityScore: 13.6,
        tag: 'must',
        evidenceLine: 'Asked in 2022, 2023 - 10 marks',
        members: [
          {
            text: 'Explain symmetric and asymmetric encryption with examples and comparison.',
            marks: 10,
            year: null,
            source: 'question_bank',
            unit: 'Unit 4: Cryptography & Network Defense',
          },
          {
            text: 'Compare symmetric encryption and asymmetric encryption.',
            marks: 10,
            year: '2022',
            source: 'past_paper',
            unit: 'Unit 4: Cryptography & Network Defense',
          },
          {
            text: 'Differentiate between symmetric (AES) and asymmetric (RSA) encryption.',
            marks: 8,
            year: '2023',
            source: 'past_paper',
            unit: 'Unit 4: Cryptography & Network Defense',
          },
        ],
      },
      {
        id: 'ec-3',
        question:
          'What is phishing? Explain common warning signs and practical defenses against phishing attacks.',
        unit: 'Unit 2: Threats & Social Engineering',
        marks: 5,
        totalMarks: 15,
        yearsAppeared: ['2022', '2024'],
        yearsCount: 2,
        occurrences: 3,
        inSyllabus: true,
        priorityScore: 11,
        tag: 'must',
        evidenceLine: 'Asked in 2022, 2024 - 5 marks',
        members: [
          {
            text: 'What is phishing? List practical ways to identify and defend against phishing attacks.',
            marks: 5,
            year: null,
            source: 'question_bank',
            unit: 'Unit 2: Threats & Social Engineering',
          },
          {
            text: 'What is phishing? Give four preventive measures.',
            marks: 5,
            year: '2022',
            source: 'past_paper',
            unit: 'Unit 2: Threats & Social Engineering',
          },
          {
            text: 'Explain phishing attacks as a social engineering threat and list defenses.',
            marks: 5,
            year: '2024',
            source: 'past_paper',
            unit: 'Unit 2: Threats & Social Engineering',
          },
        ],
      },
      {
        id: 'ec-4',
        question:
          'Explain Multi-Factor Authentication (MFA) and describe the three main authentication factors.',
        unit: 'Unit 3: Authentication & Access Control',
        marks: 5,
        totalMarks: 10,
        yearsAppeared: ['2023'],
        yearsCount: 1,
        occurrences: 2,
        inSyllabus: true,
        priorityScore: 7,
        tag: 'should',
        evidenceLine: 'Asked in 2023 - 5 marks',
        members: [
          {
            text: 'What is Multi-Factor Authentication (MFA)? Explain its three factors.',
            marks: 5,
            year: null,
            source: 'question_bank',
            unit: 'Unit 3: Authentication & Access Control',
          },
          {
            text: 'Explain Multi-Factor Authentication (MFA) and describe the three authentication factors.',
            marks: 5,
            year: '2023',
            source: 'past_paper',
            unit: 'Unit 3: Authentication & Access Control',
          },
        ],
      },
      {
        id: 'ec-5',
        question:
          'Explain the role of a firewall and how HTTPS combines asymmetric and symmetric encryption.',
        unit: 'Unit 4: Cryptography & Network Defense',
        marks: 8,
        totalMarks: 13,
        yearsAppeared: ['2024'],
        yearsCount: 1,
        occurrences: 2,
        inSyllabus: true,
        priorityScore: 7.6,
        tag: 'should',
        evidenceLine: 'Asked in 2024 - 8 marks',
        members: [
          {
            text: 'What is a firewall and how does it protect a network?',
            marks: 5,
            year: null,
            source: 'question_bank',
            unit: 'Unit 4: Cryptography & Network Defense',
          },
          {
            text: 'Explain the role of a firewall and how HTTPS uses both asymmetric and symmetric encryption.',
            marks: 8,
            year: '2024',
            source: 'past_paper',
            unit: 'Unit 4: Cryptography & Network Defense',
          },
        ],
      },
      {
        id: 'ec-6',
        question:
          'Explain Distributed Denial of Service (DDoS) attacks and how organizations maintain availability.',
        unit: 'Unit 2: Threats & Social Engineering',
        marks: 5,
        totalMarks: 10,
        yearsAppeared: ['2023'],
        yearsCount: 1,
        occurrences: 2,
        inSyllabus: true,
        priorityScore: 7,
        tag: 'should',
        evidenceLine: 'Asked in 2023 - 5 marks',
        members: [
          {
            text: 'Explain DDoS attacks and how organizations maintain system availability.',
            marks: 5,
            year: null,
            source: 'question_bank',
            unit: 'Unit 2: Threats & Social Engineering',
          },
          {
            text: 'Explain Distributed Denial of Service (DDoS) attacks and backup strategies.',
            marks: 5,
            year: '2023',
            source: 'past_paper',
            unit: 'Unit 2: Threats & Social Engineering',
          },
        ],
      },
      {
        id: 'ec-7',
        question: 'Explain ransomware attacks and the primary steps to mitigate them.',
        unit: 'Unit 2: Threats & Social Engineering',
        marks: 5,
        totalMarks: 10,
        yearsAppeared: ['2024'],
        yearsCount: 1,
        occurrences: 2,
        inSyllabus: true,
        priorityScore: 7,
        tag: 'should',
        evidenceLine: 'Asked in 2024 - 5 marks',
        members: [
          {
            text: 'Explain ransomware and the primary steps to defend against it.',
            marks: 5,
            year: null,
            source: 'question_bank',
            unit: 'Unit 2: Threats & Social Engineering',
          },
          {
            text: 'Explain ransomware attacks and practical mitigation measures.',
            marks: 5,
            year: '2024',
            source: 'past_paper',
            unit: 'Unit 2: Threats & Social Engineering',
          },
        ],
      },
      {
        id: 'ec-8',
        question: 'Differentiate between authentication and authorization.',
        unit: 'Unit 3: Authentication & Access Control',
        marks: 2,
        totalMarks: 4,
        yearsAppeared: ['2022'],
        yearsCount: 1,
        occurrences: 2,
        inSyllabus: true,
        priorityScore: 5.8,
        tag: 'if_time',
        evidenceLine: 'Asked in 2022 - 2 marks',
        members: [
          {
            text: 'Differentiate between authentication and authorization.',
            marks: 2,
            year: null,
            source: 'question_bank',
            unit: 'Unit 3: Authentication & Access Control',
          },
          {
            text: 'Define authentication and authorization.',
            marks: 2,
            year: '2022',
            source: 'past_paper',
            unit: 'Unit 3: Authentication & Access Control',
          },
        ],
      },
      {
        id: 'ec-9',
        question: 'Define the Principle of Least Privilege and Role-Based Access Control (RBAC).',
        unit: 'Unit 3: Authentication & Access Control',
        marks: 2,
        totalMarks: 6,
        yearsAppeared: ['2023', '2024'],
        yearsCount: 2,
        occurrences: 3,
        inSyllabus: true,
        priorityScore: 5.2,
        tag: 'if_time',
        evidenceLine: 'Asked in 2023, 2024 - 2 marks',
        members: [
          {
            text: 'Define the Principle of Least Privilege.',
            marks: 2,
            year: null,
            source: 'question_bank',
            unit: 'Unit 3: Authentication & Access Control',
          },
          {
            text: 'What is the Principle of Least Privilege?',
            marks: 2,
            year: '2023',
            source: 'past_paper',
            unit: 'Unit 3: Authentication & Access Control',
          },
          {
            text: 'What is Role-Based Access Control (RBAC)?',
            marks: 2,
            year: '2024',
            source: 'past_paper',
            unit: 'Unit 3: Authentication & Access Control',
          },
        ],
      },
    ],
  };

  // Pre-generated 10-mark model answer for ec-1 (works offline without any Gemini call)
  const sampleAnswer: ExamAnswerData = {
    questionId: 'ec-1',
    question: result.clusters[0].question,
    marks: 10,
    coverage: 'full',
    missingParts: [],
    formatType: 'long_essay',
    intro:
      'Cybersecurity is the practice of protecting computers, networks, servers, mobile devices, and electronic data from unauthorized access, damage, or digital attacks. The foundation of information security rests on three core principles known as the CIA Triad: Confidentiality, Integrity, and Availability.',
    sourceQuote:
      'The foundation of information security rests on three core principles known as the CIA Triad.',
    sections: [
      {
        heading: '1. Confidentiality',
        content:
          'Confidentiality ensures that sensitive information is accessible only to authorized individuals or systems.',
        points: [
          'Prevents outsiders from reading private messages or financial records.',
          'Protected using tools such as encryption, strong passwords, and strict access permissions.',
        ],
        sourceQuote:
          'Confidentiality ensures that sensitive information is accessible only to authorized individuals or systems.',
      },
      {
        heading: '2. Integrity',
        content:
          'Integrity ensures that data remains accurate, complete, and unaltered during storage or transmission.',
        points: [
          'Uses cryptographic hash functions (like SHA-256) to verify that files have not changed.',
          'Uses digital signatures to detect if a file or transaction has been tampered with by an attacker.',
        ],
        sourceQuote:
          'Integrity ensures that data remains accurate, complete, and unaltered during storage or transmission.',
      },
      {
        heading: '3. Availability',
        content:
          'Availability ensures that systems, networks, and data remain reliable and accessible to authorized users whenever needed.',
        points: [
          'Maintained using regular backups, redundant servers, failover clusters, and hardware maintenance.',
          'Requires protection against Distributed Denial of Service (DDoS) attacks.',
        ],
        sourceQuote:
          'Organizations maintain availability using regular backups, redundant servers, failover clusters, hardware maintenance, and protection against DDoS attacks.',
      },
      {
        heading: '4. Combined Defense Approach',
        content:
          'Effective cybersecurity depends on balancing all three pillars together instead of relying on a single control.',
        points: [
          'Combines technical controls, secure processes, and informed human behavior.',
          'If any single pillar fails, overall data security is compromised.',
        ],
        sourceQuote:
          'Effective cybersecurity combines technical controls, secure processes, and informed human behavior.',
      },
    ],
    diagramText: `          [ Information Security ]
                     |
     +---------------+---------------+
     |               |               |
[Confidentiality] [Integrity] [Availability]
  Encryption       SHA-256       Backups
  Passwords       Signatures    Redundancy
  Permissions     Tamper-check  DDoS defense`,
    table: {
      caption: 'Summary of the CIA Triad',
      headers: ['Principle', 'Goal', 'Key Mechanisms'],
      rows: [
        ['Confidentiality', 'Restrict access to authorized users', 'Encryption, strong passwords, permissions'],
        ['Integrity', 'Keep data accurate and unaltered', 'Cryptographic hashes (SHA-256), digital signatures'],
        ['Availability', 'Keep systems reliable and reachable', 'Regular backups, redundant servers, DDoS defense'],
      ],
    },
    example:
      'In online banking, encryption protects financial records (Confidentiality), digital signatures and SHA-256 hashes ensure a transaction amount is not tampered with (Integrity), and redundant servers plus DDoS protection keep the portal accessible when customers need it (Availability).',
    conclusion:
      'The CIA Triad provides the essential framework for designing secure systems. By applying technical controls, secure processes, and informed human behavior across Confidentiality, Integrity, and Availability, organizations protect both individuals and critical digital assets.',
    language: 'en',
    generatedAt: now,
  };

  // Pre-set realistic confidence statuses so Readiness Ring & Today's Focus shine immediately
  const confidenceMap: Record<string, ExamAnswerConfidence> = {
    'ec-3': 'know',
    'ec-8': 'know',
    'ec-1': 'shaky',
    'ec-4': 'shaky',
    'ec-2': 'dont_know',
  };

  const plan = buildExamStudyPlan({
    result,
    confidenceMap,
    mode: 'initial',
  });

  return {
    setup,
    result,
    answers: {
      'ec-1::en': sampleAnswer,
    },
    confidenceMap,
    plan,
  };
}

/**
 * Fallback LineLens explanation for sentences in the cached sample answer
 * so "click a line" still works gracefully if Gemini is unavailable or rate-limited.
 */
export function getCachedLineLensFallback(sentence: string): LineLensExplanation | null {
  const s = sentence.trim();
  const h = sentenceHash(s);
  const lower = s.toLowerCase();

  if (lower.includes('confidentiality')) {
    return {
      originalSentence: s,
      simpleExplanation:
        'Confidentiality means keeping private information hidden so only the right people or systems can see it.',
      analogy:
        'Think of sealing a letter in an opaque envelope addressed only to one person, instead of writing it on a postcard.',
      technicalTerms: [
        { term: 'Encryption', meaning: 'Scrambling readable text into unreadable code using a secret key.' },
        { term: 'Access permissions', meaning: 'Rules defining which users can view or edit a resource.' },
      ],
      whyItMatters:
        'Without confidentiality, attackers could steal passwords, messages, or banking details.',
      exampleQuestion: 'Which mechanism helps keep stored files confidential even if stolen?',
      topic: 'Unit 1: Core Security Principles',
      language: 'en',
    };
  }

  if (lower.includes('integrity') || lower.includes('sha-256') || lower.includes('tampered')) {
    return {
      originalSentence: s,
      simpleExplanation:
        'Integrity makes sure data stays exact and unchanged—no unauthorized edits or silent corruption.',
      analogy:
        'Like a tamper-evident seal on a medicine bottle: if someone opens it, the broken seal warns you immediately.',
      technicalTerms: [
        { term: 'Hash function (SHA-256)', meaning: 'Creates a unique fixed-length fingerprint of data to detect changes.' },
        { term: 'Digital signature', meaning: 'Cryptographic proof that a file came from a trusted sender and was not altered.' },
      ],
      whyItMatters:
        'If an attacker changes a bank transfer amount in transit, integrity checks catch it immediately.',
      exampleQuestion: 'Why does changing a single letter in a file completely change its SHA-256 hash?',
      topic: 'Unit 1: Core Security Principles',
      language: 'en',
    };
  }

  if (lower.includes('availability') || lower.includes('ddos') || lower.includes('backup')) {
    return {
      originalSentence: s,
      simpleExplanation:
        'Availability means authorized users can always reach the system and data whenever they need it.',
      analogy:
        'Like a hospital keeping backup generators ready so power outages never shut down essential equipment.',
      technicalTerms: [
        { term: 'Redundant servers', meaning: 'Extra standby servers that take over if the main server fails.' },
        { term: 'DDoS attack', meaning: 'Flooding a server with fake traffic to block legitimate users.' },
      ],
      whyItMatters:
        'Even secure data is useless if an outage or attack prevents legitimate users from accessing it.',
      exampleQuestion: 'How do regular backups protect availability during a ransomware attack?',
      topic: 'Unit 1: Core Security Principles',
      language: 'en',
    };
  }

  if (lower.includes('cia triad') || lower.includes('cybersecurity') || h) {
    return {
      originalSentence: s,
      simpleExplanation:
        'This line summarizes how security protects data and systems by combining technical tools, good processes, and careful user habits.',
      analogy:
        'Think of home security: you need strong locks (technology), a habit of locking doors (process), and knowing not to give keys to strangers (behavior).',
      technicalTerms: [
        { term: 'CIA Triad', meaning: 'Confidentiality, Integrity, and Availability — the three pillars of security.' },
      ],
      whyItMatters:
        'Strong exam answers connect theory directly to practical safeguards and examples.',
      exampleQuestion: 'Name the three pillars of the CIA Triad and give one control for each.',
      topic: 'Unit 1: Core Security Principles',
      language: 'en',
    };
  }

  return null;
}

/**
 * Fallback 6-MCQ practice quiz built from the sample Cybersecurity notes
 * so demo mode always completes end-to-end even when Gemini is down or rate-limited.
 */
export function createSampleUnitQuiz(unit: string): QuizData {
  return {
    title: `${unit} — Practice Quiz (Sample)`,
    topic: unit,
    difficulty: 'mixed',
    language: 'en',
    generatedAt: new Date().toISOString(),
    questions: [
      {
        id: 'sq-1',
        question: 'Which pillar of the CIA Triad ensures that sensitive data is readable only by authorized users?',
        options: ['Availability', 'Confidentiality', 'Redundancy', 'Failover'],
        correctIndex: 1,
        explanation: 'Confidentiality restricts access to sensitive information using encryption, strong passwords, and access permissions.',
        topic: unit,
        difficulty: 'easy',
      },
      {
        id: 'sq-2',
        question: 'Which technique is primarily used to verify data Integrity and detect tampering?',
        options: ['Cryptographic hash functions (SHA-256)', 'Backup generators', 'Look-alike domains', 'Load balancing'],
        correctIndex: 0,
        explanation: 'Cryptographic hashes and digital signatures reveal if data has been altered during storage or transmission.',
        topic: unit,
        difficulty: 'medium',
      },
      {
        id: 'sq-3',
        question: 'A DDoS attack directly threatens which principle of information security?',
        options: ['Confidentiality', 'Non-repudiation', 'Availability', 'Authorization'],
        correctIndex: 2,
        explanation: 'DDoS attacks flood servers with overwhelming traffic so authorized users cannot access the service.',
        topic: unit,
        difficulty: 'easy',
      },
      {
        id: 'sq-4',
        question: 'Which statement accurately compares symmetric (AES) and asymmetric (RSA) encryption?',
        options: [
          'Symmetric uses two keys and is slower than asymmetric.',
          'Symmetric uses one shared key and is fast for large files; asymmetric uses a public/private key pair.',
          'Asymmetric encryption cannot be used with HTTPS.',
          'Both require sharing the private key publicly.',
        ],
        correctIndex: 1,
        explanation: 'Symmetric encryption shares one key for speed, while asymmetric encryption uses a public/private pair to solve key distribution.',
        topic: unit,
        difficulty: 'medium',
      },
      {
        id: 'sq-5',
        question: 'What is the main advantage of Multi-Factor Authentication (MFA)?',
        options: [
          'It eliminates the need for backups.',
          'It combines at least two independent factors, reducing account takeover risk even if a password leaks.',
          'It replaces encryption inside HTTPS.',
          'It grants admin access to all users.',
        ],
        correctIndex: 1,
        explanation: 'Combining factors (something you know, have, or are) makes unauthorized login dramatically harder.',
        topic: unit,
        difficulty: 'medium',
      },
      {
        id: 'sq-6',
        question: 'Which practice is recommended to defend against both ransomware and availability loss?',
        options: [
          'Sharing passwords by email',
          'Disabling software updates',
          'Maintaining regular offline backups and timely patching',
          'Opening suspicious attachments quickly',
        ],
        correctIndex: 2,
        explanation: 'Offline backups allow recovery without paying ransom, and patching closes exploited vulnerabilities.',
        topic: unit,
        difficulty: 'easy',
      },
    ],
  };
}
