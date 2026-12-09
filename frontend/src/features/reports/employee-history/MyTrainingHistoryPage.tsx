import EmployeeRecordPage from './EmployeeRecordPage'

/** Self-Service > My Training History: the signed-in employee's own record, never anyone else's (the API decides whose). */
export default function MyTrainingHistoryPage() {
  return <EmployeeRecordPage self />
}
