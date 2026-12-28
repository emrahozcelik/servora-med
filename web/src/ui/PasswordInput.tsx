import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';

type Props = Pick<ComponentPropsWithoutRef<'input'>,
  'disabled' | 'required' | 'aria-describedby' | 'minLength' | 'maxLength'> & {
  id: string;
  name: 'currentPassword' | 'newPassword' | 'confirmation' | 'temporaryPassword';
};

const labels = {
  currentPassword: 'Mevcut parolayı',
  newPassword: 'Yeni parolayı',
  confirmation: 'Parola tekrarını',
  temporaryPassword: 'Geçici parolayı',
};

export function PasswordInput(props: Props) {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (props.disabled) setRevealed(false);
  }, [props.disabled]);
  const visible = revealed && !props.disabled;
  const action = visible ? 'Gizle' : 'Göster';
  return <div className="password-field" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setRevealed(false);
  }}>
    <input {...props} type={visible ? 'text' : 'password'} spellCheck={false} autoCapitalize="none"
      autoComplete={props.name === 'currentPassword' ? 'current-password' : 'new-password'} />
    <button type="button" className="password-toggle" disabled={props.disabled}
      aria-label={labels[props.name] + ' ' + action.toLocaleLowerCase('tr-TR')}
      aria-controls={props.id} onMouseDown={event => event.preventDefault()}
      onClick={event => {
        // Pointer activation does not focus buttons in every browser.
        event.currentTarget.focus();
        setRevealed(!visible);
      }}>{action}</button>
  </div>;
}
