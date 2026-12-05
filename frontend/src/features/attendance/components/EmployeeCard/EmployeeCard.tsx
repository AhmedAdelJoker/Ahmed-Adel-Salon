import React, { useState } from "react";
import { motion } from "framer-motion";
import { statusConfig, aiConfig, EmployeeCardHeader, EmployeeCardStats, EmployeeCardDetailsDialog } from "@/features/attendance";
import type { AttendanceRecord } from "@/types/attendance";
import type { EmployeeRecord } from "@/types/employee";

const EmployeeCard = ({ rec, employees }: { rec: AttendanceRecord; employees: EmployeeRecord[] }) => {
  const [showDetails, setShowDetails] = useState(false);
  const employee = employees?.find((e) => String(e.id) === String(rec.id));
  const empName = rec.employee_name || employee?.full_name || "موظف غير معروف";
  const empImage = employee?.profile_image_url;
  const status = rec.status || "out";
  const statusInfo = statusConfig[status] || statusConfig.out;
  const ai = rec.ai || {
    label: "ضعيف",
    color: "text-danger",
    bgColor: "bg-danger/10",
  };
  const aiInfo = aiConfig[ai.label] || aiConfig.poor;
  const lateMinutes = rec.stats?.lateMinutes || 0;

  return (
    <>
      <motion.div
        layout
        className="group relative rounded-2xl border border-line bg-raised p-4 shadow-soft transition-all hover:border-accent/30 hover:shadow-premium sm:rounded-2xl sm:p-5"
      >
        <EmployeeCardHeader
          empName={empName}
          empImage={empImage}
          status={status}
          statusInfo={statusInfo}
          aiInfo={aiInfo}
          aiLabel={ai.label}
        />

        <EmployeeCardStats
          rec={rec}
          lateMinutes={lateMinutes}
          onDetailsClick={() => setShowDetails(true)}
        />
      </motion.div>

      <EmployeeCardDetailsDialog
        open={showDetails}
        onOpenChange={setShowDetails}
        rec={rec}
        empName={empName}
        empImage={empImage}
        status={status}
        statusInfo={statusInfo}
      />
    </>
  );
};

export default EmployeeCard;
