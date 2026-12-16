import { listEnrollmentRequests } from '../../../api/learning'
import { useQuery } from '../../../hooks/useQuery'
import { useUrlFilters } from '../../../hooks/useUrlFilters'

/** The requests list, filtered and paged from the address bar. */
export function useEnrollmentRequests() {
  const { values, set, page, pageSize } = useUrlFilters({ status: '', courseId: '' })
  const query = { status: values.status, courseId: values.courseId, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listEnrollmentRequests(query, signal), `enrollment-requests:${JSON.stringify(query)}`)
  return { data, loading, error, refetch, status: values.status, courseId: values.courseId, set, page, pageSize }
}
