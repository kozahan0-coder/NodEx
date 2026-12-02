param(
 [Parameter(Mandatory=$true)][int]$HostPid,
 [Parameter(Mandatory=$true)][ValidateSet('wait','invoke','read','set','gone','snapshot','consent')][string]$Action,
 [string]$Name='',
 [string]$Text='',
 [int]$TimeoutSeconds=75
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
$root=[System.Windows.Automation.AutomationElement]::RootElement
$scope=[System.Windows.Automation.TreeScope]
$trueCondition=[System.Windows.Automation.Condition]::TrueCondition
if($Action -eq 'consent'){
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class NodexNativeButton {
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder name, int max);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,UIntPtr w,IntPtr l,uint flags,uint timeout,out UIntPtr result);
}
'@
}

function Get-HostWindows {
 @($root.FindAll($scope::Children,$trueCondition) | Where-Object {
  try { $_.Current.ProcessId -eq $HostPid } catch { $false }
 })
}
function Find-Control([string]$label,[bool]$enabled=$true,[string]$kind='any'){
 $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty,$label)
 foreach($window in (Get-HostWindows)){
  try{
   foreach($element in $window.FindAll($scope::Descendants,$condition)){
    if($enabled -and !$element.Current.IsEnabled){continue}
    if($kind -eq 'edit' -and $element.Current.ControlType -ne [System.Windows.Automation.ControlType]::Edit){continue}
    if($kind -eq 'button' -and $element.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button){continue}
    return $element
   }
  }catch{}
 }
 return $null
}
function Invoke-NativeConsent($element){
 # Only the exact enabled/visible UIA element belonging to the installed
 # host can be activated. Do not send blind keystrokes or bypass consent.
 if($element.Current.ProcessId -ne $HostPid -or $element.Current.IsOffscreen -or !$element.Current.IsEnabled){return $false}
 $handle=[IntPtr]$element.Current.NativeWindowHandle
 if($handle -ne [IntPtr]::Zero){
  [uint32]$owner=0
  [void][NodexNativeButton]::GetWindowThreadProcessId($handle,[ref]$owner)
  $class=[System.Text.StringBuilder]::new(128)
  [void][NodexNativeButton]::GetClassName($handle,$class,$class.Capacity)
  if($owner -eq $HostPid -and $class.ToString() -eq 'Button'){
   [UIntPtr]$result=[UIntPtr]::Zero
   # BM_CLICK on the verified native button, bounded in case the UI stalls.
   $sent=[NodexNativeButton]::SendMessageTimeout($handle,0x00F5,[UIntPtr]::Zero,[IntPtr]::Zero,2,3000,[ref]$result)
   if($sent -ne [IntPtr]::Zero){return $true}
   throw 'Native consent button message timed out'
  }
 }
 try{
  $pattern=$element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  if($pattern){$pattern.Invoke();return $true}
 }catch [System.InvalidOperationException]{}
 # A verified focus target is the only allowed keyboard fallback.
 $element.SetFocus()
 $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
 if($focused -and [System.Windows.Automation.Automation]::Compare($element,$focused)){
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}');return $true
 }
 return $false
}
function Safe-Snapshot {
 $windows=@(Get-HostWindows)
 $names=@('Sunucu oluştur','Davet bağlantısı oluştur','Tek tık bağlantı oluştur','Bağlantıyı kopyala','Paylaşılacak bağlantı','Mesaj yaz','Gönder','Epoch 0','Epoch 1')
 $visible=@(foreach($n in $names){$e=Find-Control $n $false;if($e){@{name=$n;offscreen=$e.Current.IsOffscreen;enabled=$e.Current.IsEnabled;controlType=$e.Current.ControlType.ProgrammaticName;nativeHandle=($e.Current.NativeWindowHandle -ne 0);invokeAvailable=$e.GetCurrentPropertyValue([System.Windows.Automation.AutomationElement]::IsInvokePatternAvailableProperty)}}})
 $errorWindow=$false
 foreach($w in $windows){try{if($w.Current.Name -match 'başlatılamadı|Tünel|Error'){$errorWindow=$true}}catch{}}
 @{windowCount=$windows.Count;visibleKnownControls=$visible;errorWindow=$errorWindow;processAlive=[bool](Get-Process -Id $HostPid -ErrorAction SilentlyContinue)} | ConvertTo-Json -Compress
}
if($Action -eq 'snapshot'){Safe-Snapshot;exit 0}
$deadline=(Get-Date).AddSeconds($TimeoutSeconds)
while((Get-Date) -lt $deadline){
 $kind=if($Action -eq 'invoke'){'button'}elseif($Action -in @('read','set')){'edit'}else{'any'}
 $element=Find-Control $Name ($Action -ne 'gone' -and $Action -ne 'read') $kind
 if($Action -eq 'gone' -and !$element){exit 0}
 if($element -and $Action -ne 'gone'){
  if($Action -eq 'wait'){exit 0}
  if($Action -eq 'consent'){
   if(Invoke-NativeConsent $element){exit 0}
   Start-Sleep -Milliseconds 300;continue
  }
  if($element.Current.IsOffscreen){$scroll=$null;if($element.TryGetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scroll)){$scroll.ScrollIntoView()}else{try{$element.SetFocus()}catch{}}}
  if($Action -eq 'invoke'){
   $pattern=$null
   if($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){$pattern.Invoke();exit 0}
   $element.SetFocus();[System.Windows.Forms.SendKeys]::SendWait('{ENTER}');exit 0
  }
  if($Action -eq 'read'){
   $pattern=$null
   if($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){[Console]::Out.Write($pattern.Current.Value);exit 0}
   throw 'Requested visible input does not provide a value pattern'
  }
  if($Action -eq 'set'){
   $pattern=$null
   if($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -and !$pattern.Current.IsReadOnly){$pattern.SetValue($Text);exit 0}
   $element.SetFocus();[System.Windows.Forms.SendKeys]::SendWait($Text);exit 0
  }
 }
 Start-Sleep -Milliseconds 300
}
# Never print unfiltered window titles or input values.
[Console]::Error.WriteLine((Safe-Snapshot))
exit 1
