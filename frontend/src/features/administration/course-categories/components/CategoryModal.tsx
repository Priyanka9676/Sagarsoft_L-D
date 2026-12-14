import { Button, Form, Input, Switch } from 'antd'
import { FolderTree } from 'lucide-react'
import type { CourseCategory } from '../../../../api/platform'
import { BrandModal } from '../../../../components/ui/BrandModal'
import { useCategoryForm } from '../hooks/useCategoryForm'
import type { CategoryFormValues } from '../types'
import { CATEGORY_LIMITS, categoryRules } from '../validation'

interface Props {
  /** the category to edit; null for a new one */
  category: CourseCategory | null
  onClose: () => void
  onSaved: () => void
}

/** The add / edit category dialog. Layout only: behaviour is useCategoryForm, rules are validation.ts. */
export function CategoryModal({ category, onClose, onSaved }: Props) {
  const { form, isEdit, busy, submit } = useCategoryForm(category, onSaved)

  return (
    <BrandModal
      open
      width={620}
      title={isEdit ? 'Edit Category' : 'New Category'}
      subtitle="Courses are grouped under these categories"
      icon={<FolderTree size={20} />}
      onCancel={onClose}
      footer={
        <div className="d-flex justify-content-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>Save</Button>
        </div>
      }
    >
      <Form<CategoryFormValues> form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="name" label="Name" rules={categoryRules.name}>
          <Input maxLength={CATEGORY_LIMITS.name} />
        </Form.Item>
        <Form.Item name="description" label="Description" rules={categoryRules.description}>
          <Input.TextArea rows={3} maxLength={CATEGORY_LIMITS.description} />
        </Form.Item>
        {isEdit && (
          <Form.Item name="active" label="Active" valuePropName="checked">
            <Switch aria-label="Category Active" />
          </Form.Item>
        )}
      </Form>
    </BrandModal>
  )
}
