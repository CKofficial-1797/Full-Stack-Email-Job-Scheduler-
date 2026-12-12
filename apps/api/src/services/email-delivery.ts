import nodemailer from 'nodemailer';

import { prisma } from '../db/prisma.js';
import { decryptSecret } from './secret-crypto.js';

interface SenderCredentials {
  password: string;
}

export const deliverEmailJob = async (emailJobId: string) => {
  const emailJob = await prisma.emailJob.findUnique({
    where: { id: emailJobId },
    include: { sender: true },
  });

  if (!emailJob) {
    throw new Error(`Email job ${emailJobId} was not found.`);
  }

  if (!emailJob.sender?.smtpHost || !emailJob.sender.smtpPort || !emailJob.sender.smtpUsername) {
    throw new Error(`Sender configuration is incomplete for email job ${emailJobId}.`);
  }

  if (!emailJob.sender.encryptedSmtpSecret) {
    throw new Error(`Sender credentials are unavailable for email job ${emailJobId}.`);
  }

  const credentials = JSON.parse(
    decryptSecret(emailJob.sender.encryptedSmtpSecret),
  ) as SenderCredentials;
  const transporter = nodemailer.createTransport({
    host: emailJob.sender.smtpHost,
    port: emailJob.sender.smtpPort,
    secure: emailJob.sender.smtpPort === 465,
    auth: {
      user: emailJob.sender.smtpUsername,
      pass: credentials.password,
    },
  });

  const response = await transporter.sendMail({
    from: `${emailJob.sender.displayName} <${emailJob.sender.email}>`,
    to: emailJob.recipientEmail,
    subject: emailJob.subject,
    text: emailJob.body,
    messageId: `<${emailJob.id}@reachinbox.local>`,
  });

  return response.messageId;
};
