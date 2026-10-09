import fs from 'fs';
import readline from 'readline';
import path from 'path';

const defaultMbox = fs.existsSync(path.join(process.cwd(), 'All mail Including Spam and Trash.mbox'))
  ? path.join(process.cwd(), 'All mail Including Spam and Trash.mbox')
  : '/home/keshav/Downloads/takeout-20260711T164035Z-2-001/Takeout/Mail/All mail Including Spam and Trash.mbox';

const MBOX_PATH = process.argv[2] || defaultMbox;
const OUTPUT_DIR = process.argv[3] || path.join(process.cwd(), 'raw-emails');

// Matches "From <sender> <Day> <Month> <Date> <Time> ..."
const MBOX_SEPARATOR_REGEX = /^From \S+ \w{3} \w{3} \d{1,2} \d{2}:\d{2}:\d{2}/;

async function extractMbox() {
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  if (!fs.existsSync(MBOX_PATH)) {
    console.error(`Error: mbox file not found at ${MBOX_PATH}`);
    process.exit(1);
  }

  console.log(`Reading from: ${MBOX_PATH}`);
  console.log(`Outputting to: ${OUTPUT_DIR}`);

  const fileStream = fs.createReadStream(MBOX_PATH);
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  });

  let emailCount = 0;
  let currentWriteStream: fs.WriteStream | null = null;
  let isInsideEmail = false;

  for await (const line of rl) {
    if (MBOX_SEPARATOR_REGEX.test(line)) {
      if (currentWriteStream) {
        currentWriteStream.end();
      }
      emailCount++;
      const emailPath = path.join(OUTPUT_DIR, `email_${emailCount}.eml`);
      currentWriteStream = fs.createWriteStream(emailPath);
      isInsideEmail = true;
      
      // Optionally skip writing the "From " line to the eml file, 
      // but usually eml files don't need it. We'll write it just to be safe,
      // or we can skip it. EML files usually start with standard headers (e.g., Return-Path or Delivered-To).
      // We will just keep it as part of the raw file, or skip it. Let's skip it as it's an mbox artifact.
      continue;
    }
    
    if (isInsideEmail && currentWriteStream) {
      currentWriteStream.write(line + '\n');
    }
  }

  if (currentWriteStream) {
    currentWriteStream.end();
  }

  console.log(`Extracted ${emailCount} emails to ${OUTPUT_DIR}`);
}

extractMbox().catch(console.error);
