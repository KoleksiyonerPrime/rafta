import type { Profile } from '../lib/types'

const sizes = { xs: 'h-6 w-6 text-[10px]', sm: 'h-8 w-8 text-xs', md: 'h-12 w-12 text-base', lg: 'h-28 w-28 text-4xl' }

export default function Avatar({ profile, size = 'md', className = '' }: {
  profile: Pick<Profile, 'avatar_url' | 'display_name' | 'username'> | null
  size?: keyof typeof sizes
  className?: string
}) {
  const name = profile?.display_name || profile?.username || '?'
  const cls = `${sizes[size]} shrink-0 rounded-full object-cover ${className}`
  if (profile?.avatar_url) return <img src={profile.avatar_url} alt={name} className={cls} referrerPolicy="no-referrer" />
  return (
    <div className={`${cls} grid place-items-center bg-gradient-to-br from-accent to-accent-2 font-semibold text-white`}>
      {name.trim().charAt(0).toLocaleUpperCase()}
    </div>
  )
}
