export type Role = "super_admin" | "admin" | "teacher" | "bursar" | "parent";

export interface User {
  id: string;
  name: string;
  username: string;
  role: Role;
  email?: string;
  phone?: string;
  qualification?: string;
  subjectIds?: string[];
  classIds?: string[];
  acedemicYear?: string;
}

export interface SchoolClass {
  id: string;
  className: string;
  fullName?: string;
  department?: string;
  acedemicYear?: string;
  academicYear?: string;
}

export interface Subject {
  id: string;
  name: string;
  code?: string;
  classIds: string[];
  teacherIds: string[];
  classTeacherAssignments?: { classId: string; teacherIds: string[] }[];
}

export interface Student {
  id: string;
  fullName: string;
  admissionNumber?: string;
  matricule?: string;
  photoUrl?: string;
  classId: string;
  parentName?: string;
}

export interface Mark {
  id?: string;
  studentId: string;
  subjectId: string;
  classId: string;
  sequence: string;
  academicyear: string;
  score: number;
  recordedBy?: string;
}

export interface MarksDraft {
  first: Record<string, string>;
  second: Record<string, string>;
}
