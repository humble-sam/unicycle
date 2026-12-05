/**
 * Seed list of cities and colleges (revision round 2). Only cities that have a Unicycle city community.
 * Every seeded college is marked needs_review = true; the owner confirms or edits them in Admin → Colleges
 * (see docs/COLLEGES.md). Bhopal entries come from the app's existing signup dropdown (src/lib/constants.ts).
 * `legacy` lists exact strings found in existing profiles that map unambiguously to the college.
 */
const CITIES = [
  { slug: 'lucknow', name: 'Lucknow', community: 'lucknow-city' },
  { slug: 'bhopal', name: 'Bhopal', community: 'bhopal-city' },
  { slug: 'gorakhpur', name: 'Gorakhpur', community: 'gorakhpur-city' },
];

const COLLEGES = [
  // Lucknow
  { city: 'lucknow', slug: 'university-of-lucknow', name: 'University of Lucknow', community: 'lucknow-university', legacy: ['Lucknow University — Lucknow', 'lucknow university', 'Lucknow University'] },
  { city: 'lucknow', slug: 'bbau-lucknow', name: 'Babasaheb Bhimrao Ambedkar University (BBAU)' },
  { city: 'lucknow', slug: 'aktu-lucknow', name: 'Dr. A.P.J. Abdul Kalam Technical University (AKTU)' },
  { city: 'lucknow', slug: 'iet-lucknow', name: 'Institute of Engineering and Technology (IET) Lucknow' },
  { city: 'lucknow', slug: 'integral-university', name: 'Integral University' },
  { city: 'lucknow', slug: 'amity-lucknow', name: 'Amity University Lucknow' },
  { city: 'lucknow', slug: 'iim-lucknow', name: 'Indian Institute of Management (IIM) Lucknow' },
  { city: 'lucknow', slug: 'iiit-lucknow', name: 'IIIT Lucknow' },
  { city: 'lucknow', slug: 'kgmu', name: "King George's Medical University (KGMU)" },
  { city: 'lucknow', slug: 'rmlnlu', name: 'Dr. Ram Manohar Lohiya National Law University' },
  { city: 'lucknow', slug: 'isabella-thoburn', name: 'Isabella Thoburn College' },
  { city: 'lucknow', slug: 'lucknow-christian-college', name: 'Lucknow Christian College' },
  { city: 'lucknow', slug: 'national-pg-college-lucknow', name: 'National P.G. College' },
  // Bhopal (from the existing signup list)
  { city: 'bhopal', slug: 'iiit-bhopal', name: 'IIIT Bhopal', community: 'iiit-bhopal', legacy: ['IIIT Bhopal', 'Iiit bhopal', 'iiit bhopal'] },
  { city: 'bhopal', slug: 'manit-bhopal', name: 'Maulana Azad National Institute of Technology (MANIT)', legacy: ['Maulana Azad National Institute of Technology(MNIT)'] },
  { city: 'bhopal', slug: 'lnct-bhopal', name: 'Lakshmi Narain College of Technology (LNCT)', legacy: ['Lakshmi Narain College of Technology (LNCT) Bhopal'] },
  { city: 'bhopal', slug: 'rgpv-bhopal', name: 'Rajiv Gandhi Proudyogiki Vishwavidyalaya (RGPV)', legacy: ['Rajiv Gandhi Proudyogiki Vishwavidyalaya (R.G.P.V) Bhopal'] },
  { city: 'bhopal', slug: 'oct-bhopal', name: 'Oriental College of Technology (OCT)', legacy: ['Oriental College of Technology Bhopal(OCT)'] },
  { city: 'bhopal', slug: 'tit-bhopal', name: 'Technocrats Institute of Technology (TIT)', legacy: ['Technocrats Institute of Technology (TIT) Bhopal'] },
  { city: 'bhopal', slug: 'sirt-bhopal', name: 'Sagar Institute of Research & Technology (SIRT)', legacy: ['Sagar Institute of Research & Technology (SIRT) Bhopal'] },
  { city: 'bhopal', slug: 'peoples-university-bhopal', name: "People's University", legacy: ["People's University Bhopal"] },
  { city: 'bhopal', slug: 'barkatullah-university', name: 'Barkatullah University', legacy: ['Barkatullah University Bhopal'] },
  { city: 'bhopal', slug: 'aiims-bhopal', name: 'AIIMS Bhopal', legacy: ['AIMS Bhopal'] },
  { city: 'bhopal', slug: 'rkdf-university-bhopal', name: 'RKDF University', legacy: ['RKDF University Bhopal'] },
  { city: 'bhopal', slug: 'madhyanchal-university', name: 'Madhyanchal Professional University', legacy: ['Madhyanchal Professional University Bhopal'] },
  { city: 'bhopal', slug: 'iiser-bhopal', name: 'IISER Bhopal' },
  { city: 'bhopal', slug: 'nliu-bhopal', name: 'National Law Institute University (NLIU)' },
  // Gorakhpur
  { city: 'gorakhpur', slug: 'ddu-gorakhpur-university', name: 'Deen Dayal Upadhyaya Gorakhpur University', community: 'gorakhpur-university', legacy: ['Deen Dayal Upadhyaya Gorakhpur University — Gorakhpur'] },
  { city: 'gorakhpur', slug: 'mmmut-gorakhpur', name: 'Madan Mohan Malaviya University of Technology (MMMUT)' },
  { city: 'gorakhpur', slug: 'brd-medical-college', name: 'BRD Medical College' },
  { city: 'gorakhpur', slug: 'aiims-gorakhpur', name: 'AIIMS Gorakhpur' },
  { city: 'gorakhpur', slug: 'st-andrews-gorakhpur', name: "St. Andrew's College" },
  { city: 'gorakhpur', slug: 'mahayogi-gorakhnath-university', name: 'Mahayogi Gorakhnath University' },
];

const TASK_CATEGORIES = [
  { slug: 'writing', name: 'Writing' },
  { slug: 'design', name: 'Design' },
  { slug: 'video-editing', name: 'Video editing' },
  { slug: 'coding', name: 'Coding' },
  { slug: 'tutoring', name: 'Tutoring' },
  { slug: 'other', name: 'Other' },
];

const TASK_RULES = [
  'No illegal goods or services.',
  'No harassment, stalking or anything that targets a person.',
  'No exam impersonation, ghost-writing of graded work or anything that breaks your college\'s academic-integrity rules.',
  'No requests for personal data, OTPs or account access.',
  'Unicycle does not handle payments — agree and settle the amount between yourselves.',
];

module.exports = { CITIES, COLLEGES, TASK_CATEGORIES, TASK_RULES };
