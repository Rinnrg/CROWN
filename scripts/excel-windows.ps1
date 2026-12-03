param(
  [Parameter(Mandatory = $true)][string]$Operation,
  [Parameter(Mandatory = $true)][string]$Payload
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

function Get-ExcelApplication([bool]$Create) {
  try {
    return [Runtime.InteropServices.Marshal]::GetActiveObject("Excel.Application")
  } catch {
    if ($Create) {
      return New-Object -ComObject Excel.Application
    }
    throw "Microsoft Excel desktop is not running."
  }
}

function Get-Workbook($Excel, [string]$Name) {
  foreach ($Book in $Excel.Workbooks) {
    if ($Book.Name -eq $Name) {
      return $Book
    }
  }
  throw "Workbook '$Name' is not open in Excel."
}

function Convert-RangeToRows($Values, $Range) {
  $Rows = [System.Collections.Generic.List[object]]::new()
  if ($Range.Cells.Count -eq 1) {
    $Rows.Add(@($Values))
    return ,$Rows.ToArray()
  }
  for ($Row = 1; $Row -le $Range.Rows.Count; $Row++) {
    $Items = [System.Collections.Generic.List[object]]::new()
    for ($Column = 1; $Column -le $Range.Columns.Count; $Column++) {
      $Items.Add($Values[$Row, $Column])
    }
    $Rows.Add($Items.ToArray())
  }
  return ,$Rows.ToArray()
}

try {
  $Data = ConvertFrom-Json -InputObject $Payload
  if ($Operation -eq "running") {
    try {
      $Excel = Get-ExcelApplication $false
      $Result = $true
    } catch {
      $Result = $false
    }
  } else {
    $Excel = Get-ExcelApplication ($Operation -eq "open")
    switch ($Operation) {
      "version" { $Result = [string]$Excel.Version }
      "list" {
        $Result = @()
        foreach ($Book in $Excel.Workbooks) { $Result += [string]$Book.Name }
      }
      "open" {
        $Excel.Visible = $true
        $Book = $Excel.Workbooks.Open([string]$Data.path, 0, $false)
        $Result = [string]$Book.Name
      }
      default {
        $Book = Get-Workbook $Excel ([string]$Data.workbook)
        switch ($Operation) {
          "path" { $Result = [string]$Book.FullName }
          "range" {
            $Range = $Book.Worksheets.Item([string]$Data.sheet).Range([string]$Data.address)
            $Result = Convert-RangeToRows $Range.Value2 $Range
          }
          "formulas" {
            $Range = $Book.Worksheets.Item([string]$Data.sheet).Range([string]$Data.address)
            $Result = Convert-RangeToRows $Range.Formula $Range
          }
          "evaluate" {
            $Value = $Book.Worksheets.Item([string]$Data.sheet).Evaluate([string]$Data.expression)
            $Result = if ($null -eq $Value) { "" } else { [string]$Value }
          }
          "formula" {
            $Value = $Book.Worksheets.Item([string]$Data.sheet).Range([string]$Data.address).Formula
            $Result = if ($null -eq $Value) { "" } else { [string]$Value }
          }
          "batch" {
            $Sheet = $Book.Worksheets.Item([string]$Data.sheet)
            foreach ($Write in $Data.writes) {
              $Range = $Sheet.Range([string]$Write.addr)
              if ($Write.mode -eq "formula") {
                $Range.Formula = [string]$Write.value
              } elseif ($Write.value -is [string]) {
                $TextFlag = $Write.text -eq "force" -or ($Write.text -and [string]$Write.value -match '^[\d.]+$')
                if ($TextFlag -and [string]$Range.NumberFormat -ne "@") {
                  $Range.Value2 = "'" + [string]$Write.value
                } else {
                  $Range.Value2 = [string]$Write.value
                }
              } else {
                $Range.Value2 = $Write.value
              }
            }
            $Result = "ok"
          }
          "select" {
            $Excel.Goto($Book.Worksheets.Item([string]$Data.sheet).Range([string]$Data.address))
            $Result = "ok"
          }
          "save" {
            $Book.Save()
            $Result = "ok"
          }
          "calculation" { $Result = [int]$Excel.Calculation }
          default { throw "Unsupported operation: $Operation" }
        }
      }
    }
  }
  ConvertTo-Json -InputObject $Result -Compress -Depth 8
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
