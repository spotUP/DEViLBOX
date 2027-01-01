# Writes the names of upstream's unit tests, in the order UnitTests::runAllTests calls them, as T(name) lines.
# Upstream stops at the first test that fails; with the list every test runs and is reported on its own.
import re
import sys

source = open(sys.argv[1], encoding='utf-8', errors='replace').read()


def calls(function):
    body = re.search(r'void UnitTests::' + function + r'\(\)\s*\{(.*?)\n\t\}', source, re.S).group(1)
    body = re.sub(r'//[^\n]*', '', body)
    return re.findall(r'^\s*(\w+)\(\);', body, re.M)


names = []
for name in calls('runAllTests'):
    names += calls(name) if name == 'multiInstructionTests' else [name]

open(sys.argv[2], 'w').write(''.join('T(%s)\n' % n for n in names))
