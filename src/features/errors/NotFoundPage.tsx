import { Link } from 'react-router-dom'
import { Button, Result } from 'antd'

export default function NotFoundPage({ showBackToStart = true }: { showBackToStart?: boolean }) {
  return (
    <Result
      status="404"
      title="Page Not Found"
      subTitle="This page does not exist."
      extra={showBackToStart ? <Link to="/"><Button type="primary">Back to Start</Button></Link> : undefined}
    />
  )
}
