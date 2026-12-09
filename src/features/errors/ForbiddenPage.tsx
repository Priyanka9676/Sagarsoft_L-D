import { Link } from 'react-router-dom'
import { Button, Result } from 'antd'

export default function ForbiddenPage() {
  return (
    <Result
      status="403"
      title="You do not have access to this page"
      subTitle="Your role does not include the privilege needed here. If you think this is a mistake, ask your administrator."
      extra={<Link to="/"><Button type="primary">Back to Start</Button></Link>}
    />
  )
}
