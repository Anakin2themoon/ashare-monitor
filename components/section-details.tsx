import type {ReactNode} from 'react';
export default function SectionDetails({title,children}:{title:string;children:ReactNode}){return <details className="section-details"><summary>{title}</summary><div className="section-details-body">{children}</div></details>;}
