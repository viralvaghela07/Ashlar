import {
  Baby,
  Bone,
  Brain,
  Ear,
  Eye,
  Flower,
  Heartbeat,
  PersonSimple,
  Pill,
  Stethoscope,
  Tooth,
  Wind,
  type Icon,
} from '@phosphor-icons/react';

const KINDS: [RegExp, Icon][] = [
  [/cardio|heart/i, Heartbeat],
  [/pa?ediat|child/i, Baby],
  [/dent|prostho/i, Tooth],
  [/ortho|bone/i, Bone],
  [/neuro|psych/i, Brain],
  [/ophth|eye/i, Eye],
  [/\bent\b|oto/i, Ear],
  [/derma|skin/i, PersonSimple],
  [/gyn|obst/i, Flower],
  [/pulmo|chest/i, Wind],
  [/general|family|physician/i, Stethoscope],
];
export const iconFor = (specialty: string) => KINDS.find(([pattern]) => pattern.test(specialty))?.[1] ?? Pill;

/** Suggestions when a doctor registers, so the same field is not spelled five ways in the search. */
export const COMMON = [
  'General Physician',
  'Cardiologist',
  'Dentist',
  'Dermatologist',
  'ENT Specialist',
  'Gynecologist',
  'Neurologist',
  'Ophthalmologist',
  'Orthopedic Surgeon',
  'Pediatrician',
  'Psychiatrist',
  'Pulmonologist',
];
