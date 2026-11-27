import { useCallback, useEffect, useRef, useState } from "react";
import { Search, Plus, Trash2, Pencil, Filter, Download, FileText, Printer, Camera, RefreshCw, ImagePlus, Upload, X, Loader2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { CompactPageLoader } from "@/components/CompactPageLoader";
import { getStoredSchoolSection } from "@/lib/schoolSystem";
import { toast } from "sonner";
import axios from "axios";
import jsPDF from "jspdf";
import "jspdf-autotable";

const API_BASE = import.meta.env.VITE_API_URL;
const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || "dbq5gkepx";
const CLOUDINARY_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || "vildash";

// FIX: this now uses fetch instead of the global axios instance.
// The global axios instance may carry defaults/interceptors meant for your own
// API (Authorization header, withCredentials, baseURL, Content-Type). Those get
// sent to api.cloudinary.com too, and Cloudinary's CORS rules reject them, which
// the browser reports as a generic "Network Error". fetch ignores axios globals.
// We also send a Blob instead of a large base64 string (smaller and more reliable).
async function uploadStudentPhotoToCloudinary(imageData: string): Promise<string> {
  let blob: Blob;
  try {
    blob = await (await fetch(imageData)).blob();
  } catch {
    throw new Error("Could not read the captured image. Please try again.");
  }

  const formData = new FormData();
  formData.append("file", blob, "student.jpg");
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
      { method: "POST", body: formData } // no custom headers, no credentials
    );
  } catch {
    throw new Error("Could not reach Cloudinary. Check your connection, or any ad-blocker/VPN/firewall blocking api.cloudinary.com.");
  }

  const data: { secure_url?: string; error?: { message?: string } } = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error?.message || `Cloudinary upload failed (${response.status})`);
  }
  if (!data.secure_url?.startsWith("https://")) {
    throw new Error("Cloudinary did not return a secure photo URL");
  }
  return data.secure_url;
}

// Types
export interface Student {
  id: string;
  fullName: string;
  gender: string;
  section: "englophone";
  dob: string;
  classId: string;
  department: string;
  parentName: string;
  parentPhone: string;
  address: string;
  photoUrl?: string;
  photoCloudinaryUrl?: string;
  photoLocalUrl?: string;
  registrationDate: string;
  feesPaid: number;
  feesDue: number;
  tuitionFee?: number;
  tuitionInstallments?: number;
  tuitionFeePaid?: number;
  tuitionInstallmentsPaid?: number;
  registrationFeeRequired?: boolean;
  registrationFeeAmount?: number;
  registrationFeePaid?: number;
  upfrontPayment?: number;
  firstInstallment?: number;
  secondInstallment?: number;
  thirdInstallment?: number;
  registrationRequirements?: Array<{ id: string; label: string; checked?: boolean }>;
  // Ledger of individual payments (populated by the pay-fees route).
  feePayments?: Array<{ feeType: "tuition" | "registration"; amount: number; installmentNumber?: number; paidAt: string }>;
}

export interface Class {
  id: string;
  className: string;
  department: string;
  cycle: string;
  schoolSection: "englophone";
  acedemicYear: string;
  classMasterId: string;
  tuitionFee: number;
  tuitionInstallments: number;
  registrationFeeRequired: boolean;
  registrationFeeAmount: number;
}

export function getClassTotalFee(schoolClass?: Class): number {
  if (!schoolClass) return 0;
  return Number(schoolClass.tuitionFee || 0)
    + (schoolClass.registrationFeeRequired ? Number(schoolClass.registrationFeeAmount || 0) : 0);
}

// Helper to check if ID is a MongoDB ObjectId
const isMongoDBId = (id: string): boolean => {
  return /^[0-9a-fA-F]{24}$/.test(id);
};

// Normalize a student row coming from the API (_id -> id, default section).
const mapStudents = (rows: any[] = []): Student[] => rows.map((student: any) => ({
  ...student,
  id: student._id || student.id,
  section: student.section || "englophone",
}));

// The student list is paginated on the server: the browser only ever holds and
// renders one page of rows (50 by default), which keeps this screen fast even
// with 5,000+ students.
const PAGE_SIZE_OPTIONS = [25, 50, 100, 200];
const DEFAULT_PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;

export function StudentsPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [feeStatusFilter, setFeeStatusFilter] = useState<string>("all");
  const [editing, setEditing] = useState<Student | null>(null);
  const [showNew, setShowNew] = useState(false);
  // Server-driven list state (pagination + loading)
  const [listLoading, setListLoading] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [exporting, setExporting] = useState(false);
  const listRequestRef = useRef(0);

  const role: string = "admin";
  const canEdit = role === "super_admin" || role === "admin";

  // ---------------------------------------------------------------------
  // Server-side filtering + pagination: the API filters, counts and slices,
  // so the browser never has to store or render the whole school at once.
  // ---------------------------------------------------------------------
  const buildFilterParams = useCallback(() => ({
    section: getStoredSchoolSection(),
    classId: classFilter !== "all" ? classFilter : undefined,
    search: q || undefined,
    feeStatus: feeStatusFilter !== "all" ? feeStatusFilter : undefined,
  }), [classFilter, q, feeStatusFilter]);

  const fetchClasses = useCallback(async () => {
    const classesRes = await axios.get(`${API_BASE}/classes`, { params: { section: getStoredSchoolSection() } });
    if (!classesRes.data.success) return [];

    const mappedClasses = classesRes.data.data.map((cls: any) => ({
      ...cls,
      id: cls._id || cls.id,
      schoolSection: cls.schoolSection || cls.section || "englophone",
      tuitionFee: Number(cls.tuitionFee) || 0,
      tuitionInstallments: Number(cls.tuitionInstallments) || 1,
      registrationFeeRequired: Boolean(cls.registrationFeeRequired),
      registrationFeeAmount: Number(cls.registrationFeeAmount) || 0,
    }));
    setClasses(mappedClasses);
    return mappedClasses;
  }, []);

  // One page of students (the previous page stays visible while it loads).
  const loadStudents = useCallback(async (targetPage: number) => {
    const requestId = ++listRequestRef.current;
    setListLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/students`, {
        params: { ...buildFilterParams(), page: targetPage, limit: pageSize },
      });
      if (requestId !== listRequestRef.current) return; // a newer request won
      if (!res.data.success) return;

      const mappedStudents = mapStudents(res.data.data);
      const totalCount = Number(res.data.total ?? mappedStudents.length);
      const lastPage = Math.max(1, Number(res.data.pages ?? Math.ceil(totalCount / pageSize)));

      setTotal(totalCount);
      if (targetPage > lastPage) {
        // The requested page disappeared (deletion or filter change).
        setPage(lastPage);
        return;
      }
      setStudents(mappedStudents);
    } catch (error: any) {
      if (requestId !== listRequestRef.current) return;
      toast.error(error.response?.data?.message || "Failed to fetch students");
      console.error("Error fetching students:", error);
    } finally {
      if (requestId === listRequestRef.current) {
        setListLoading(false);
        setLoading(false);
      }
    }
  }, [buildFilterParams, pageSize]);

  // Exports and printing need every matching student, not just the visible page.
  const fetchAllMatching = useCallback(async () => {
    const res = await axios.get(`${API_BASE}/students`, { params: buildFilterParams() });
    return mapStudents(res.data?.data);
  }, [buildFilterParams]);

  // First paint: load the classes, then let the list effect below fetch the
  // first page. The historical "open on the first class" behaviour is kept.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mappedClasses = await fetchClasses();
        if (cancelled) return;
        if (mappedClasses.length) {
          setClassFilter((current) => (current === "all" ? mappedClasses[0].id : current));
        }
      } catch (error: any) {
        if (cancelled) return;
        toast.error(error.response?.data?.message || "Failed to fetch data");
        console.error("Error fetching data:", error);
        setLoading(false);
      } finally {
        if (!cancelled) setClassesLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [fetchClasses]);

  // Reload the visible page whenever the filters, the page or an edit change.
  useEffect(() => {
    if (!classesLoaded) return;
    void loadStudents(page);
  }, [classesLoaded, page, reloadToken, loadStudents]);

  // Re-read the list (and the class rosters) after create / update / delete.
  const refreshList = useCallback(async () => {
    try {
      await fetchClasses();
    } catch (error) {
      console.error("Error refreshing classes:", error);
    }
    setReloadToken((token) => token + 1);
  }, [fetchClasses]);

  // Typing in the search box triggers a single request once the user pauses.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      if (next === q) return;
      setQ(next);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput, q]);

  const changeClassFilter = (value: string) => {
    setClassFilter(value);
    setPage(1);
  };

  const changeFeeStatusFilter = (value: string) => {
    setFeeStatusFilter(value);
    setPage(1);
  };

  const changePageSize = (value: number) => {
    setPageSize(value);
    setPage(1);
  };

  // The API already applied the filters, so the loaded rows are the rows shown.
  const filtered = students;
  const pageCount = Math.max(1, Math.ceil((total || 0) / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  // CREATE - Add new student
  const createStudent = async (student: Student) => {
    try {
      if (!student.fullName.trim()) {
        toast.error("Full name is required");
        return;
      }
      if (!student.parentPhone.trim()) {
        toast.error("Parent phone is required");
        return;
      }
      if (!student.classId) {
        toast.error("Class is required");
        return;
      }

      const classObj = classes.find(c => c.id === student.classId);
      const totalFee = getClassTotalFee(classObj);
      if (!classObj || (classObj.className !== "Graduated" && classObj.tuitionFee <= 0)) {
        toast.error("Configure this class's tuition in Classes & Subjects before enrolling students");
        return;
      }
      const tuitionPaid = Number(student.tuitionFeePaid) || 0;
      const registrationPaid = Number(student.registrationFeePaid) || 0;
      const upfrontPayment = Math.max(0, Number((student as any).upfrontPayment) || 0);
      const feesPaid = tuitionPaid + registrationPaid + upfrontPayment;
      const feesDue = Math.max(0, totalFee - feesPaid);

      const studentData = {
        fullName: student.fullName.trim(),
        gender: student.gender,
        section: classObj.schoolSection || student.section || "englophone",
        dob: student.dob,
        classId: student.classId,
        department: student.department,
        parentName: student.parentName.trim(),
        parentPhone: student.parentPhone.trim(),
        address: student.address.trim(),
        photoUrl: student.photoUrl || "",
        registrationDate: student.registrationDate || new Date().toISOString().slice(0, 10),
        feesPaid,
        feesDue,
        tuitionFee: classObj.tuitionFee,
        tuitionInstallments: classObj.tuitionInstallments,
        tuitionFeePaid: tuitionPaid + upfrontPayment,
        tuitionInstallmentsPaid: Number(student.tuitionInstallmentsPaid) || 0,
        registrationFeeRequired: classObj.registrationFeeRequired,
        registrationFeeAmount: classObj.registrationFeeRequired ? classObj.registrationFeeAmount : 0,
        registrationFeePaid: registrationPaid,
      };

      console.log("➕ Creating new student");
      const response = await axios.post(`${API_BASE}/students`, studentData);
      if (response.data.success) {
        toast.success("Student added successfully");
        await refreshList();
        setShowNew(false);
      }
    } catch (error: any) {
      const data = error?.response?.data;
      const detail =
        (Array.isArray(data?.errors) && data.errors.length ? data.errors.join(", ") : "") ||
        data?.message ||
        error?.message ||
        "Could not save student";
      console.error("Error creating student:", data ?? error);
      toast.error(detail);
      throw error;
    }
  };

  // UPDATE - Update existing student
  const updateStudent = async (student: Student) => {
    try {
      if (!student.fullName.trim()) {
        toast.error("Full name is required");
        return;
      }
      if (!student.parentPhone.trim()) {
        toast.error("Parent phone is required");
        return;
      }
      if (!student.classId) {
        toast.error("Class is required");
        return;
      }

      // Make sure we have a valid ID
      if (!student.id || !isMongoDBId(student.id)) {
        toast.error("Invalid student ID. Cannot update.");
        console.error("Invalid ID for update:", student.id);
        return;
      }

      const classObj = classes.find(c => c.id === student.classId);
      const totalFee = getClassTotalFee(classObj);
      if (!classObj || (classObj.className !== "Graduated" && classObj.tuitionFee <= 0)) {
        toast.error("Configure this class's tuition in Classes & Subjects before enrolling students");
        return;
      }
      // The "amount the student pays now" field is the running TOTAL paid so far
      // (tuition + registration). Split it: keep the registration portion already
      // recorded, apply the rest to tuition, so the backend invariant
      // feesPaid = tuitionFeePaid + registrationFeePaid is preserved.
      const registrationRequired = Boolean(classObj.registrationFeeRequired);
      const registrationFeeAmount = registrationRequired ? Number(classObj.registrationFeeAmount) || 0 : 0;
      // The fee field holds the TOTAL paid so far (tuition + registration).
      const totalPaid = Math.max(0, Number(student.upfrontPayment) || 0);
      // Registration is settled first, up to the amount the class requires; the
      // remainder is applied to tuition. This keeps tuitionFeePaid +
      // registrationFeePaid == totalPaid, the invariant the backend relies on.
      const registrationPaid = registrationRequired ? Math.min(registrationFeeAmount, totalPaid) : 0;
      const tuitionFeePaid = Math.max(0, totalPaid - registrationPaid);
      const feesPaid = tuitionFeePaid + registrationPaid;
      const feesDue = Math.max(0, totalFee - feesPaid);

      const studentData = {
        fullName: student.fullName.trim(),
        gender: student.gender,
        section: classObj.schoolSection || student.section || "englophone",
        dob: student.dob,
        classId: student.classId,
        department: student.department,
        parentName: student.parentName.trim(),
        parentPhone: student.parentPhone.trim(),
        address: student.address.trim(),
        photoUrl: student.photoUrl || "",
        registrationDate: student.registrationDate || new Date().toISOString().slice(0, 10),
        feesPaid,
        feesDue,
        tuitionFee: classObj.tuitionFee,
        tuitionInstallments: classObj.tuitionInstallments,
        tuitionFeePaid,
        tuitionInstallmentsPaid: Number(student.tuitionInstallmentsPaid) || 0,
        firstInstallment: Number(student.firstInstallment) || 0,
        secondInstallment: Number(student.secondInstallment) || 0,
        thirdInstallment: Number(student.thirdInstallment) || 0,
        registrationRequirements: Array.isArray(student.registrationRequirements)
          ? student.registrationRequirements
          : [],
        registrationFeeRequired: registrationRequired,
        registrationFeeAmount,
        registrationFeePaid: registrationPaid,
      };

      console.log("🔄 Updating student with ID:", student.id);

      const response = await axios.put(`${API_BASE}/students/${student.id}`, studentData);
      if (response.data.success) {
        toast.success("Student updated successfully");
        await refreshList();
        setEditing(null);
      }
    } catch (error: any) {
      console.error("Error updating student:", error);
      handleApiError(error);
    }
  };

  // Handle API errors
  const handleApiError = (error: any) => {
    if (error.response) {
      const errorMessage = error.response.data?.message || "Operation failed";
      if (error.response.status === 409) {
        toast.error("Duplicate entry. This student may already exist.");
      } else if (error.response.status === 400) {
        toast.error(`Validation error: ${errorMessage}`);
      } else if (error.response.status === 404) {
        toast.error("Student not found. It may have been deleted.");
      } else if (error.response.status === 500) {
        toast.error("Server error. Please try again later.");
      } else {
        toast.error(errorMessage);
      }
    } else if (error.request) {
      toast.error("No response from server. Please check your connection.");
    } else {
      toast.error(`Error: ${error.message}`);
    }
  };

  // DELETE - Delete a student
  const deleteStudent = async (id: string) => {
    // Check if id exists and is valid
    if (!id) {
      toast.error("Student ID is missing. Cannot delete.");
      console.error("Missing ID for delete");
      return;
    }

    if (!isMongoDBId(id)) {
      toast.error("Invalid student ID format. Cannot delete.");
      console.error("Invalid ID for delete:", id);
      return;
    }

    if (!window.confirm("Are you sure you want to delete this student?")) return;

    try {
      console.log("🗑️ Deleting student with ID:", id);
      const response = await axios.delete(`${API_BASE}/students/${id}`);
      if (response.data.success) {
        toast.success("Student deleted successfully");
        await refreshList();
      }
    } catch (error: any) {
      console.error("Error deleting student:", error);
      handleApiError(error);
    }
  };

  // Exports and printing always work on every student matching the current
  // filters (not only the page on screen), so the downloads stay complete.
  const fetchExportRows = async (): Promise<Student[] | null> => {
    setExporting(true);
    const loadingToast = toast.loading("Preparing export...");
    try {
      const rows = await fetchAllMatching();
      if (!rows.length) {
        toast.error("No students match your filters");
        return null;
      }
      return rows;
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to load the students to export");
      console.error("Error loading students fo
