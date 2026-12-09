import { useEffect } from 'react'
import { Form } from 'antd'
import { createCategory, updateCategory, type CourseCategory } from '../../../../api/platform'
import { useMutation } from '../../../../hooks/useMutation'
import { toCategoryInput, toCategoryStatus, toFormValues } from '../mappers'
import type { CategoryFormValues } from '../types'

/**
 * The category form's behaviour: its starting values, and saving (a new category, or the changes of `category`).
 * `onSaved` runs after a successful save; failures are shown by useMutation (field errors on the form, else a toast).
 */
export function useCategoryForm(category: CourseCategory | null, onSaved: () => void) {
  const [form] = Form.useForm<CategoryFormValues>()
  const isEdit = category !== null

  useEffect(() => { form.setFieldsValue(toFormValues(category)) }, [category, form])

  const save = useMutation(
    (values: CategoryFormValues) =>
      category
        ? updateCategory(category.id, { ...toCategoryInput(values), status: toCategoryStatus(values) })
        : createCategory(toCategoryInput(values)),
    { form, success: isEdit ? 'Category saved.' : 'Category added.', onSuccess: onSaved },
  )

  return { form, isEdit, busy: save.busy, submit: save.run }
}
