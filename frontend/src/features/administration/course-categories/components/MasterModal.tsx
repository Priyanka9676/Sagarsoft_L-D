import { Button, Form, Input, Switch } from 'antd'
import { FolderTree } from 'lucide-react'
import type { CourseMaster, MasterKind } from '../../../../api/platform'
import { BrandModal } from '../../../../components/ui/BrandModal'
import { TAG_MAX } from '../../../learning-management/content/courseValidation'
import { useMasterForm } from '../hooks/useMasterForm'
import { MASTER_WORDS, type MasterFormValues } from '../types'
import { masterNameRules } from '../validation'

interface Props {
  kind: MasterKind
  /** the grade or band to edit; null for a new one */
  row: CourseMaster | null
  onClose: () => void
  onSaved: () => void
}

/** The add / edit dialog of a grade or a band. */
export function MasterModal({ kind, row, onClose, onSaved }: Props) {
  const { form, isEdit, busy, submit } = useMasterForm(kind, row, onSaved)
  const word = MASTER_WORDS[kind]

  return (
    <BrandModal
      open
      width={480}
      title={isEdit ? `Edit ${word}` : `New ${word}`}
      subtitle={`A course can be meant for several ${kind}`}
      icon={<FolderTree size={20} />}
      onCancel={onClose}
      footer={
        <div className="d-flex justify-content-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" loading={busy} onClick={() => form.submit()}>Save</Button>
        </div>
      }
    >
      <Form<MasterFormValues> form={form} layout="vertical" onFinish={submit}>
        <Form.Item name="name" label="Name" rules={masterNameRules}>
          <Input maxLength={TAG_MAX} />
        </Form.Item>
        {isEdit && (
          <Form.Item name="active" label="Active" valuePropName="checked">
            <Switch aria-label={`${word} Active`} />
          </Form.Item>
        )}
      </Form>
    </BrandModal>
  )
}
