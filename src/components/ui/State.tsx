import type { ReactNode } from 'react'
import { Button, Empty, Result } from 'antd'
import { ApiError } from '../../api/client'
import { TenantLoader } from './TenantLoader'

export function LoadingBlock({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="tloader-block" role="status" aria-live="polite">
      <TenantLoader />
      <strong>{label}</strong>
      <small>This usually takes a few seconds</small>
    </div>
  )
}

export function ErrorBlock({ error, message, onRetry }: { error?: unknown; message?: string; onRetry?: () => void }) {
  const status = error instanceof ApiError ? error.status : undefined
  const text = message ?? (error instanceof Error ? error.message : 'Something went wrong.')
  if (status === 403) {
    return <Result status="403" title="Access Denied" subTitle="You do not have permission to view this. Ask an administrator if you need access." />
  }
  if (status === 404) {
    return <Result status="404" title="Not Found" subTitle={text} />
  }
  return (
    <Result
      status="warning"
      title="We could not load this"
      subTitle={text}
      extra={onRetry ? <Button type="primary" onClick={onRetry}>Try Again</Button> : undefined}
    />
  )
}

export function EmptyBlock({ text = 'Nothing to show yet.', children }: { text?: string; children?: ReactNode }) {
  return (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text} className="py-4">
      {children}
    </Empty>
  )
}
