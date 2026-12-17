import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLocation, useNavigate } from 'react-router-dom';

export function FloatingActionButton() {
  const location = useLocation();
  const navigate = useNavigate();

  const handleClick = () => {
    if (location.pathname === '/inventory') {
      const event = new CustomEvent('openAddInventory');
      window.dispatchEvent(event);
    } else if (location.pathname === '/customers') {
      const event = new CustomEvent('openAddCustomer');
      window.dispatchEvent(event);
    } else if (location.pathname === '/jobs') {
      const event = new CustomEvent('openAddJob');
      window.dispatchEvent(event);
    }
  };

  const labels: Record<string, string> = { '/inventory': 'Add item', '/customers': 'Add customer', '/jobs': 'Add job' };
  const label = labels[location.pathname];

  if (!label) return null;

  return (
    <Button
      size="icon"
      aria-label={label}
      className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 h-14 w-14 rounded-full shadow-lg md:hidden z-40 bg-primary text-primary-foreground hover:bg-primary/90"
      onClick={handleClick}
    >
      <Plus className="h-6 w-6" />
    </Button>
  );
}
