import { useEffect } from 'react'
import { Form } from 'antd'
import { createMaster, updateMaster, type CourseMaster, type MasterKind } from '../../../../api/platform'
import { useMutation } from '../../../../hooks/useMutation'
import { MASTER_WORDS, type MasterFormValues } from '../types'

/** The grade / band form's behaviour: its starting values, and saving (a new one, or the changes of `row`). */
export function useMasterForm(kind: MasterKind, row: CourseMaster | null, onSaved: () => void) {
  const [form] = Form.useForm<MasterFormValues>()
  const isEdit = row !== null

  useEffect(() => { form.setFieldsValue({ name: row?.name ?? '', active: row ? row.status === 'Active' : true }) }, [row, form])

  const save = useMutation(
    ({ name, active }: MasterFormValues) =>
      row
        ? updateMaster(kind, row.id, { name: name.trim(), status: active ? 'Active' : 'Inactive' })
        : createMaster(kind, { name: name.trim() }),
    { form, success: `${MASTER_WORDS[kind]} ${isEdit ? 'saved' : 'added'}.`, onSuccess: onSaved },
  )

  return { form, isEdit, busy: save.busy, submit: save.run }
}
