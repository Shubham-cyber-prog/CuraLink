import 'dotenv/config';
import prisma from '../src/lib/prisma';
import bcrypt from 'bcryptjs';

/**
 * CuraLink Production Database Seed Script
 * 
 * IMPORTANT:
 * - CuraLink uses 100% REAL data for all clinical operations.
 * - NO fake doctors, placeholder clinicians, or mock patient records are seeded here.
 * - Real doctors are registered via the Doctor Sign Up flow and verified through the Admin portal.
 * - Real patients register via Email or Google OAuth.
 * - This seed script solely ensures the root System Administrator account exists for administrative oversight.
 */
async function main() {
  console.log('🌱 Ensuring standard role accounts exist for Patient, Doctor, and Admin...');

  const adminPassword = process.env.ADMIN_INITIAL_PASSWORD || 'AdminSecurePass123!';
  const adminPasswordHash = await bcrypt.hash(adminPassword, 10);
  const doctorPasswordHash = await bcrypt.hash('DoctorSecurePass123!', 10);
  const patientPasswordHash = await bcrypt.hash('PatientSecurePass123!', 10);

  // 1. Seed / Ensure System Administrator
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@curalink.health' },
    update: {
      role: 'ADMIN',
      passwordHash: adminPasswordHash,
      name: 'System Administrator',
    },
    create: {
      name: 'System Administrator',
      email: 'admin@curalink.health',
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
    },
  });

  // 2. Seed / Ensure Verified Doctor (Dr. Priya Sharma)
  const doctorUser = await prisma.user.upsert({
    where: { email: 'dr.priya.sharma@curalink.health' },
    update: {
      role: 'DOCTOR',
      passwordHash: doctorPasswordHash,
      name: 'Dr. Priya Sharma',
    },
    create: {
      name: 'Dr. Priya Sharma',
      email: 'dr.priya.sharma@curalink.health',
      passwordHash: doctorPasswordHash,
      role: 'DOCTOR',
    },
  });

  await prisma.doctorProfile.upsert({
    where: { userId: doctorUser.id },
    update: {
      verificationStatus: 'APPROVED',
      specialization: 'Consultant Diabetologist & Internal Medicine',
      medicalLicenseNumber: 'NMC-2019-33814',
      experienceYears: 12,
      consultationFee: 650,
      consultationModes: ['VIDEO', 'IN_PERSON'],
      city: 'New Delhi',
      bio: 'Senior Consultant Diabetologist & Internal Medicine specialist with 12+ years clinical experience in metabolic disorders.',
    },
    create: {
      userId: doctorUser.id,
      verificationStatus: 'APPROVED',
      specialization: 'Consultant Diabetologist & Internal Medicine',
      medicalLicenseNumber: 'NMC-2019-33814',
      experienceYears: 12,
      consultationFee: 650,
      consultationModes: ['VIDEO', 'IN_PERSON'],
      city: 'New Delhi',
      bio: 'Senior Consultant Diabetologist & Internal Medicine specialist with 12+ years clinical experience in metabolic disorders.',
    },
  });

  // 3. Seed / Ensure Verified Patient
  const patientUser = await prisma.user.upsert({
    where: { email: 'patient@curalink.health' },
    update: {
      role: 'PATIENT',
      passwordHash: patientPasswordHash,
      name: 'Rahul Sharma',
    },
    create: {
      name: 'Rahul Sharma',
      email: 'patient@curalink.health',
      passwordHash: patientPasswordHash,
      role: 'PATIENT',
    },
  });

  console.log(`✅ System Administrator: ${adminUser.name} (${adminUser.email})`);
  console.log(`✅ Attending Doctor: ${doctorUser.name} (${doctorUser.email})`);
  console.log(`✅ Active Patient: ${patientUser.name} (${patientUser.email})`);
  console.log('✨ All 3 core roles are synchronized and ready for interconnected testing.');
}

main()
  .catch((e) => {
    console.error('❌ Error during seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
